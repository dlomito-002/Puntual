import { distanciaMetros } from "@carrousel/dominio";
import type { Jornada, Parque, Resumen } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorServidor } from "../../datos/cliente.js";
import { consultarResumen, marcarEntrada, marcarSalida } from "../../datos/jornadas.js";
import { obtenerPosicion, type Posicion } from "../../datos/ubicacion.js";
import { CLAVE_RESUMEN } from "./consultas.js";

/** Lo que se va a marcar. En la salida el parque puede no estar ya en la lista (RN-17). */
export type Marcaje =
  | { tipo: "entrada"; parque: Parque }
  | { tipo: "salida"; jornada: Jornada; parque: Parque | undefined };

/** Un marcaje con la posición tomada para él. */
interface Intento {
  marcaje: Marcaje;
  posicion: Posicion;
  ubicadoEn: number;
}

export interface MarcajeHecho {
  jornada: Jornada;
  posicion: Posicion;
  parque: Parque | undefined;
}

/** Pasado este tiempo, la posición ya no es la de ahora y se vuelve a pedir (RNF-13). */
const POSICION_VIGENTE_MS = 60_000;

const pareceFuera = ({ marcaje: { parque }, posicion }: Intento): boolean =>
  parque !== undefined && distanciaMetros(posicion, parque) > parque.radioMetros;

const enviarIntento = ({ marcaje, posicion }: Intento): Promise<Jornada> =>
  marcaje.tipo === "entrada" ? marcarEntrada(marcaje.parque.id, posicion) : marcarSalida(posicion);

/** La jornada que dejó el marcaje si llegó al servidor; si no llegó, undefined. */
const buscarMarcada = (marcaje: Marcaje, { actual, ultimas }: Resumen): Jornada | undefined =>
  marcaje.tipo === "entrada"
    ? (actual ?? undefined)
    : ultimas.find(({ id, salidaEn }) => id === marcaje.jornada.id && salidaEn !== null);

/**
 * B2: pide la posición y la envía. Lo que se marca queda fijado al tocar el
 * botón y viaja con el intento: la pantalla puede cambiar mientras el GPS busca.
 * Si parece estar fuera espera a que la persona lo confirme, pero quien decide
 * es el servidor.
 */
export function useMarcar() {
  const cliente = useQueryClient();
  const [fuera, setFuera] = useState<Intento | null>(null);
  const refrescar = (): void => {
    void cliente.invalidateQueries({ queryKey: CLAVE_RESUMEN });
  };

  const enviar = useMutation({ mutationFn: enviarIntento, onSettled: refrescar });
  const ubicar = useMutation({
    mutationFn: async (marcaje: Marcaje): Promise<Intento> => ({
      marcaje,
      posicion: await obtenerPosicion(),
      ubicadoEn: Date.now(),
    }),
  });
  const comprobar = useMutation({
    mutationFn: async ({ marcaje }: Intento): Promise<Jornada | undefined> =>
      buscarMarcada(marcaje, await consultarResumen()),
    onSettled: refrescar,
  });

  const ocupado = ubicar.isPending ? "ubicando" : enviar.isPending ? "enviando" : null;
  const intento = enviar.variables;
  // Se cortó la red: el marcaje pudo llegar o no.
  const enDuda =
    enviar.error instanceof ErrorServidor && enviar.error.codigo === "SIN_CONEXION" && !comprobar.isSuccess;
  const jornada = enviar.data ?? comprobar.data;
  const hecho: MarcajeHecho | null =
    jornada && intento ? { jornada, posicion: intento.posicion, parque: intento.marcaje.parque } : null;

  const limpiar = (): void => {
    setFuera(null);
    enviar.reset();
    comprobar.reset();
  };
  const marcar = (marcaje: Marcaje): void => {
    if (ocupado) {
      return;
    }
    limpiar();
    // En la llamada y no en useMutation: si la persona ya salió de la pantalla, no se marca.
    ubicar.mutate(marcaje, {
      onSuccess: (nuevo) => (pareceFuera(nuevo) ? setFuera(nuevo) : enviar.mutate(nuevo)),
    });
  };

  return {
    /** Lo que se está marcando, aunque los datos de la pantalla hayan cambiado. */
    enMarcha: ubicar.isPending ? ubicar.variables : enviar.isPending ? enviar.variables.marcaje : null,
    ocupado,
    /** Posición que parece fuera de la geocerca y espera confirmación. */
    fuera,
    /** Marcaje del que no se sabe si llegó. */
    sinConfirmar: enDuda ? intento : undefined,
    noLlego: comprobar.isSuccess && !comprobar.data,
    hecho,
    error: ubicar.error ?? (comprobar.isSuccess ? null : enviar.error),
    marcar,
    confirmar: () => {
      if (!fuera || ocupado) {
        return;
      }
      if (Date.now() - fuera.ubicadoEn > POSICION_VIGENTE_MS) {
        marcar(fuera.marcaje);
        return;
      }
      setFuera(null);
      enviar.mutate(fuera);
    },
    descartar: limpiar,
    comprobar: () => {
      if (intento && !comprobar.isPending) {
        comprobar.mutate(intento);
      }
    },
    errorAlComprobar: comprobar.error,
    comprobando: comprobar.isPending,
  } as const;
}
