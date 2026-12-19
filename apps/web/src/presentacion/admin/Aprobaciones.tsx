import type { SolicitudPendiente } from "@carrousel/esquemas";
import { useState } from "react";
import { Aviso } from "../componentes/Aviso.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { duracion, fueraDelParque, minutosEntre, nombreCentro, tramo } from "../formato.js";
import { useAprobaciones } from "./consultas.js";
import { type Decision, RevisarSolicitud } from "./RevisarSolicitud.js";

/** La solicitud se guarda entera: la lista puede cambiar mientras el admin la revisa. */
interface EnCurso {
  decision: Decision;
  solicitud: SolicitudPendiente;
}

/** C1: bandeja de horas extras por revisar. */
export function Aprobaciones() {
  const perfil = useMiPerfil();
  const aprobaciones = useAprobaciones();
  const [enCurso, setEnCurso] = useState<EnCurso | null>(null);
  const [resultado, setResultado] = useState<string | null>(null);

  if (enCurso && perfil.data) {
    return (
      <RevisarSolicitud
        {...enCurso}
        zona={perfil.data.empresa.zonaHoraria}
        alTerminar={(mensaje) => {
          setResultado(mensaje);
          setEnCurso(null);
        }}
        alVolver={() => setEnCurso(null)}
      />
    );
  }
  return (
    <>
      <Titulo>Horas extras pendientes</Titulo>
      {resultado && <Aviso tipo="exito">{resultado}</Aviso>}
      <ConDatos consultas={[perfil, aprobaciones]}>
        {({ empresa }, solicitudes) => (
          <Bandeja
            solicitudes={solicitudes}
            zona={empresa.zonaHoraria}
            alElegir={(elegida) => {
              setResultado(null);
              setEnCurso(elegida);
            }}
          />
        )}
      </ConDatos>
    </>
  );
}

interface PropiedadesBandeja {
  solicitudes: readonly SolicitudPendiente[];
  zona: string;
  alElegir: (elegida: EnCurso) => void;
}

function Bandeja({ solicitudes, zona, alElegir }: PropiedadesBandeja) {
  if (solicitudes.length === 0) {
    return <p className="ayuda">No hay solicitudes pendientes de tu equipo.</p>;
  }
  return (
    <ul className="bandeja" aria-label="Pendientes">
      {solicitudes.map((solicitud) => {
        const { id, empleado, inicio, fin, parque, centro, jornada, justificacion } = solicitud;
        const cuando = tramo(inicio, fin, zona);
        const fuera = jornada && fueraDelParque(jornada);
        return (
          <li key={id}>
            <p>
              <strong>{empleado.nombre}</strong>
              <br />
              {cuando} ({duracion(minutosEntre(inicio, fin))})
              <br />
              {parque.nombre}, {nombreCentro(centro)}
              <br />
              {jornada ? `Jornada: ${tramo(jornada.entradaEn, jornada.salidaEn, zona)}` : "Sin jornada que la respalde"}
              {fuera && <span className="fuera"> {fuera}</span>}
            </p>
            <p className="escrito escrito-corto">{justificacion}</p>
            <div className="acciones">
              <button
                type="button"
                className="boton"
                aria-label={`Aprobar la de ${empleado.nombre}, ${cuando}`}
                onClick={() => alElegir({ decision: "aprobar", solicitud })}
              >
                Aprobar
              </button>
              <button
                type="button"
                className="boton boton-secundario"
                aria-label={`Rechazar la de ${empleado.nombre}, ${cuando}`}
                onClick={() => alElegir({ decision: "rechazar", solicitud })}
              >
                Rechazar
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
