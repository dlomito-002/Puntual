import { diaSemana } from "@carrousel/dominio";
import { Link } from "react-router";
import { ConDatos } from "../componentes/ConDatos.js";
import { useAhora } from "../jornadas/consultas.js";
import { RUTAS } from "../rutas.js";
import { useMiHorario } from "./consultas.js";
import { DatosTurno } from "./DatosTurno.js";

/** B1. Carga aparte: si falla, el resto del inicio sigue sirviendo para marcar. */
export function HorarioDeHoy({ zona }: { zona: string }) {
  const horario = useMiHorario();
  const hoy = diaSemana(useAhora(), zona);
  return (
    <section>
      <h2>Horario de hoy</h2>
      <ConDatos consultas={[horario]}>
        {(turnos) => {
          const turno = turnos.find(({ dia }) => dia === hoy);
          return turno ? (
            <div>
              <DatosTurno turno={turno} />
            </div>
          ) : (
            <p>Hoy no tienes horario.</p>
          );
        }}
      </ConDatos>
      <p className="enlaces">
        <Link to={RUTAS.miHorario}>Ver mi horario</Link>
      </p>
    </section>
  );
}
