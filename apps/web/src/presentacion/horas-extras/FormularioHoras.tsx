import { instanteEscrito, localDesdeInstante, rangoValido } from "@carrousel/dominio";
import {
  CODIGOS_ERROR,
  type HorasDetectadas,
  JUSTIFICACION_MAXIMA,
  JUSTIFICACION_MINIMA,
  type SolicitudHoras,
} from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useNavigate } from "react-router";
import { solicitarHoras } from "../../datos/horas-extras.js";
import { AreaTexto } from "../componentes/AreaTexto.js";
import { Aviso } from "../componentes/Aviso.js";
import { CampoFechaHora } from "../componentes/CampoFechaHora.js";
import { FalloDeCarga } from "../componentes/Cargando.js";
import { Formulario } from "../componentes/Formulario.js";
import { Selector } from "../componentes/Selector.js";
import { duracion, minutosEntre, nombreCentro, tramo } from "../formato.js";
import { RUTAS } from "../rutas.js";
import { CLAVE_DETECTADAS, CLAVE_SOLICITUDES, type useCentrosHabilitados } from "./consultas.js";

/** Lo elegido, si sigue entre las opciones; y si solo hay una, esa. */
export function elegida(opciones: readonly { id: string }[], id: string): string {
  if (opciones.some((opcion) => opcion.id === id)) {
    return id;
  }
  return opciones.length === 1 ? (opciones[0]?.id ?? "") : "";
}

const comprobarJustificacion = (texto: string): string =>
  texto.trim().length < JUSTIFICACION_MINIMA ? `Escribe al menos ${JUSTIFICACION_MINIMA} caracteres.` : "";

interface Propiedades {
  /** Vacío mientras no se elija el lugar. */
  origen: { parqueId: string; jornadaId?: string };
  centros: ReturnType<typeof useCentrosHabilitados>;
  zona: string;
  /** B4: las horas con las que se rellena. */
  propuesta?: HorasDetectadas;
  /** El lugar: para elegirlo, o el que ya está decidido. */
  children: ReactNode;
}

export function FormularioHoras({ origen, centros, zona, propuesta, children }: Propiedades) {
  const [centro, setCentro] = useState("");
  const [inicio, setInicio] = useState(propuesta ? localDesdeInstante(propuesta.inicio, zona) : "");
  const [fin, setFin] = useState(propuesta ? localDesdeInstante(propuesta.fin, zona) : "");
  const [justificacion, setJustificacion] = useState("");
  // Una salida olvidada puede dar más de 24 horas: eso se avisa ya al abrir.
  const [intentado, setIntentado] = useState(propuesta !== undefined && !rangoValido(propuesta.inicio, propuesta.fin));
  const centroCostoId = elegida(centros.data ?? [], centro);
  const { enviar, enviando, error } = useSolicitar();

  // Sin propuesta, con la zona vigente aunque cambie mientras se escribe: la hora escrita es la que se verá en la lista.
  const desde = instanteEscrito(inicio, zona, propuesta ? [propuesta.inicio, propuesta.entradaEn] : []);
  const hasta = instanteEscrito(fin, zona, propuesta ? [propuesta.fin, propuesta.salidaEn] : []);
  const rango = desde && hasta && rangoValido(desde, hasta) ? { inicio: desde, fin: hasta } : null;
  const alEnviar = (): void => {
    setIntentado(true);
    if (rango) {
      enviar({ ...origen, centroCostoId, ...rango, justificacion });
    }
  };

  return (
    <Formulario boton="Enviar solicitud" enviando={enviando} error={error} alEnviar={alEnviar}>
      {/* Bloqueado mientras se envía: lo que se cambiara no iría en la solicitud. */}
      <fieldset className="pila sin-marco" disabled={enviando}>
        {children}
        <SelectorCentroHabilitado
          sinLugar={origen.parqueId === ""}
          centros={centros}
          valor={centroCostoId}
          alCambiar={setCentro}
        />
        <CampoFechaHora etiqueta="Inicio" valor={inicio} alCambiar={setInicio} />
        <CampoFechaHora etiqueta="Fin" valor={fin} alCambiar={setFin} />
        {rango && (
          <p className="ayuda">
            {tramo(rango.inicio, rango.fin, zona)} ({duracion(minutosEntre(rango.inicio, rango.fin))})
          </p>
        )}
        {/* Solo tras intentarlo: al teclear el año, el campo pasa por fechas que no valen. */}
        {intentado && !rango && <Aviso tipo="error">{CODIGOS_ERROR.RANGO_INVALIDO}</Aviso>}
        <AreaTexto
          etiqueta="Justificación"
          ayuda="Qué hiciste o harás, y por qué hace falta."
          required
          maxLength={JUSTIFICACION_MAXIMA}
          comprobar={comprobarJustificacion}
          valor={justificacion}
          alCambiar={setJustificacion}
        />
      </fieldset>
    </Formulario>
  );
}

interface PropiedadesCentro {
  sinLugar: boolean;
  centros: ReturnType<typeof useCentrosHabilitados>;
  valor: string;
  alCambiar: (id: string) => void;
}

/** RN-23: solo los centros habilitados en el lugar elegido. */
function SelectorCentroHabilitado({ sinLugar, centros, valor, alCambiar }: PropiedadesCentro) {
  const cargando = centros.isPending ? "Cargando centros…" : "Elige un centro";
  return (
    <>
      <Selector
        etiqueta="Centro de costo"
        vacio={sinLugar ? "Elige antes el lugar" : cargando}
        opciones={(centros.data ?? []).map((centro) => ({ valor: centro.id, texto: nombreCentro(centro) }))}
        valor={valor}
        alCambiar={alCambiar}
        disabled={sinLugar}
      />
      {centros.isError && !centros.data && (
        <FalloDeCarga error={centros.error} reintentar={() => void centros.refetch()} />
      )}
    </>
  );
}

/** Envía la solicitud y lleva a la lista, donde ya aparece como pendiente. */
function useSolicitar() {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const { mutate, isPending, error } = useMutation({
    mutationFn: solicitarHoras,
    onSuccess: (nueva) => {
      cliente.setQueryData<SolicitudHoras[]>(CLAVE_SOLICITUDES, (previas) => previas && [nueva, ...previas]);
    },
    onSettled: () => {
      void cliente.invalidateQueries({ queryKey: CLAVE_SOLICITUDES });
      void cliente.invalidateQueries({ queryKey: CLAVE_DETECTADAS });
    },
  });
  return {
    enviando: isPending,
    error,
    // La navegación va aquí: si la persona ya salió de la pantalla, no se la mueve de donde esté.
    enviar: (datos: Parameters<typeof solicitarHoras>[0]): void =>
      mutate(datos, {
        onSuccess: ({ id }) => void navegar(RUTAS.horasExtras, { replace: true, state: { enviada: id } }),
      }),
  };
}
