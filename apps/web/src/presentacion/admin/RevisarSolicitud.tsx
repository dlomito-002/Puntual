import { COMENTARIO_REVISION_MAXIMO, type SolicitudPendiente } from "@carrousel/esquemas";
import { useState } from "react";
import { aprobarSolicitud, rechazarSolicitud } from "../../datos/horas-extras.js";
import { AreaTexto } from "../componentes/AreaTexto.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { duracion, fueraDelParque, minutosEntre, nombreCentro, tramo } from "../formato.js";
import { CLAVE_APROBACIONES } from "./consultas.js";
import { useResolver } from "./useResolver.js";

const DECISIONES = {
  aprobar: { boton: "Aprobar", hecho: "Aprobaste", resolver: aprobarSolicitud },
  rechazar: { boton: "Rechazar", hecho: "Rechazaste", resolver: rechazarSolicitud },
} as const;

export type Decision = keyof typeof DECISIONES;

interface Propiedades {
  decision: Decision;
  solicitud: SolicitudPendiente;
  zona: string;
  alTerminar: (mensaje: string) => void;
  alVolver: () => void;
}

/** C1: confirmar la decisión, con la solicitud entera a la vista y un comentario opcional. */
export function RevisarSolicitud({ decision, solicitud, zona, alTerminar, alVolver }: Propiedades) {
  const { boton, hecho, resolver } = DECISIONES[decision];
  const { empleado } = solicitud;
  const [comentario, setComentario] = useState("");
  const { enviar, enviando, error } = useResolver(CLAVE_APROBACIONES, solicitud.id, resolver);
  return (
    <>
      <Titulo>{`${boton} horas extras`}</Titulo>
      <DatosSolicitud solicitud={solicitud} zona={zona} />
      <Formulario
        boton={boton}
        enviando={enviando}
        error={error}
        alEnviar={() => enviar(comentario, () => alTerminar(`${hecho} las horas extras de ${empleado.nombre}.`))}
      >
        <AreaTexto
          etiqueta="Comentario (opcional)"
          ayuda={`${empleado.nombre} lo verá junto al resultado.`}
          maxLength={COMENTARIO_REVISION_MAXIMO}
          valor={comentario}
          alCambiar={setComentario}
        />
      </Formulario>
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}

function DatosSolicitud({ solicitud, zona }: { solicitud: SolicitudPendiente; zona: string }) {
  const { empleado, inicio, fin, parque, centro, jornada, justificacion } = solicitud;
  const fuera = jornada && fueraDelParque(jornada);
  return (
    <dl className="datos">
      <dt>Persona</dt>
      <dd>{empleado.nombre}</dd>
      <dt>Cuándo</dt>
      <dd>
        {tramo(inicio, fin, zona)} ({duracion(minutosEntre(inicio, fin))})
      </dd>
      <dt>Lugar</dt>
      <dd>{parque.nombre}</dd>
      <dt>Centro de costo</dt>
      <dd>{nombreCentro(centro)}</dd>
      <dt>Jornada</dt>
      <dd>
        {jornada ? tramo(jornada.entradaEn, jornada.salidaEn, zona) : "Ninguna la respalda"}
        {fuera && <span className="fuera"> {fuera}</span>}
      </dd>
      <dt>Justificación</dt>
      <dd className="escrito">{justificacion}</dd>
    </dl>
  );
}
