import type { Incidencia, Jornada } from "@carrousel/esquemas";
import { fueraDelParque, textoIncidencia } from "../formato.js";

/** Lo que hay que mirar de una jornada: marcajes fuera del parque e incidencias (RN-13, RN-18). */
export function Senales({ jornada }: { jornada: Jornada & { incidencias: readonly Incidencia[] } }) {
  const fuera = fueraDelParque(jornada);
  const textos = [...(fuera ? [fuera] : []), ...jornada.incidencias.map(textoIncidencia)];
  return (
    textos.length > 0 && (
      <div className="senales">
        {textos.map((texto) => (
          <span key={texto} className="fuera">
            {texto}
          </span>
        ))}
      </div>
    )
  );
}
