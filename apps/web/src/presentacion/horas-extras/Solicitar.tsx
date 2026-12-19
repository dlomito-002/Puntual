import { instanteDesdeLocal, rangoValido } from "@carrousel/dominio";
import {
  CODIGOS_ERROR,
  JUSTIFICACION_MAXIMA,
  JUSTIFICACION_MINIMA,
  type Parque,
  type SolicitudHoras,
} from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { solicitarHoras } from "../../datos/horas-extras.js";
import { AreaTexto } from "../componentes/AreaTexto.js";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { FalloDeCarga } from "../componentes/Cargando.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Formulario } from "../componentes/Formulario.js";
import { Selector } from "../componentes/Selector.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { duracion, minutosEntre, nombreCentro, tramo } from "../formato.js";
import { useParques } from "../jornadas/consultas.js";
import { RUTAS } from "../rutas.js";
import { CLAVE_SOLICITUDES, useCentrosHabilitados } from "./consultas.js";

/** B3: solicitar horas extras, ya hechas o por hacer. */
export function Solicitar() {
  const perfil = useMiPerfil();
  const parques = useParques();
  return (
    <>
      <Titulo>Solicitar horas extras</Titulo>
      <ConDatos consultas={[perfil, parques]}>
        {({ empresa }, lugares) =>
          lugares.length === 0 ? (
            <Aviso tipo="info">No tienes ningún lugar disponible. Habla con tu administrador.</Aviso>
          ) : (
            <FormularioHoras lugares={lugares} zona={empresa.zonaHoraria} />
          )
        }
      </ConDatos>
    </>
  );
}

/** RN-33. Sin el máximo, el navegador admite años de seis cifras. */
const FECHA_Y_HORA = { type: "datetime-local", max: "9999-12-31T23:59", ayuda: "En la hora de tu empresa." } as const;

/** Lo elegido, si sigue entre las opciones; y si solo hay una, esa. */
function elegida(opciones: readonly { id: string }[], id: string): string {
  if (opciones.some((opcion) => opcion.id === id)) {
    return id;
  }
  return opciones.length === 1 ? (opciones[0]?.id ?? "") : "";
}

const comprobarJustificacion = (texto: string): string =>
  texto.trim().length < JUSTIFICACION_MINIMA ? `Escribe al menos ${JUSTIFICACION_MINIMA} caracteres.` : "";

function FormularioHoras({ lugares, zona }: { lugares: readonly Parque[]; zona: string }) {
  const [lugar, setLugar] = useState("");
  const [centro, setCentro] = useState("");
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");
  const [justificacion, setJustificacion] = useState("");
  const [intentado, setIntentado] = useState(false);
  const parqueId = elegida(lugares, lugar);
  const centros = useCentrosHabilitados(parqueId);
  const centroCostoId = elegida(centros.data ?? [], centro);
  const { enviar, enviando, error } = useSolicitar();

  const desde = instanteDesdeLocal(inicio, zona);
  const hasta = instanteDesdeLocal(fin, zona);
  const rango = desde && hasta && rangoValido(desde, hasta) ? { inicio: desde, fin: hasta } : null;
  const alEnviar = (): void => {
    setIntentado(true);
    if (rango) {
      enviar({ parqueId, centroCostoId, ...rango, justificacion });
    }
  };

  return (
    <Formulario boton="Enviar solicitud" enviando={enviando} error={error} alEnviar={alEnviar}>
      {/* Bloqueado mientras se envía: lo que se cambiara no iría en la solicitud. */}
      <fieldset className="pila sin-marco" disabled={enviando}>
        <Selector
          etiqueta="Lugar"
          vacio="Elige un lugar"
          opciones={lugares.map(({ id, nombre }) => ({ valor: id, texto: nombre }))}
          valor={parqueId}
          alCambiar={setLugar}
        />
        <SelectorCentroHabilitado
          sinLugar={parqueId === ""}
          centros={centros}
          valor={centroCostoId}
          alCambiar={setCentro}
        />
        <Campo {...FECHA_Y_HORA} etiqueta="Inicio" valor={inicio} alCambiar={setInicio} />
        <Campo {...FECHA_Y_HORA} etiqueta="Fin" valor={fin} alCambiar={setFin} />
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
    onSettled: () => void cliente.invalidateQueries({ queryKey: CLAVE_SOLICITUDES }),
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
