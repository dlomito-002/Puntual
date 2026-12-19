import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiHorario } from "./consultas.js";
import { DatosTurno } from "./DatosTurno.js";
import { SEMANA } from "./semana.js";

/** B6. */
export function MiHorario() {
  const horario = useMiHorario();
  return (
    <>
      <Titulo>Mi horario</Titulo>
      <ConDatos consultas={[horario]}>
        {(turnos) => (
          <ul className="semana" aria-label="Semana">
            {SEMANA.map(({ dia, nombre }) => {
              const turno = turnos.find((otro) => otro.dia === dia);
              return (
                <li key={dia}>
                  <strong>{nombre}</strong>
                  <div>{turno ? <DatosTurno turno={turno} /> : <p className="ayuda">Sin turno</p>}</div>
                </li>
              );
            })}
          </ul>
        )}
      </ConDatos>
      <p className="ayuda">Lo asigna tu administrador. Las horas son las de tu empresa.</p>
    </>
  );
}
