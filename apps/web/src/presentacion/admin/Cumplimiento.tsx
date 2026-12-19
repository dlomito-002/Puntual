import type { JornadaDelEquipo } from "@carrousel/esquemas";
import { useState } from "react";
import type { FiltroCumplimiento } from "../../datos/jornadas.js";
import { AvisoError } from "../componentes/Aviso.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Selector } from "../componentes/Selector.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { duracion, hora, minutosEntre, minutosLegibles, tramo } from "../formato.js";
import { useEquipo } from "../horarios/consultas.js";
import { Senales } from "../jornadas/Senales.js";
import { useCumplimiento } from "./consultas.js";

/** C4: las jornadas del equipo frente a su horario. */
export function Cumplimiento() {
  const perfil = useMiPerfil();
  const equipo = useEquipo();
  const [filtro, setFiltro] = useState<FiltroCumplimiento>({ persona: "", revisar: false });
  return (
    <>
      <Titulo>Cumplimiento</Titulo>
      <ConDatos consultas={[perfil, equipo]}>
        {({ empresa }, personas) => (
          <>
            <Selector
              etiqueta="Persona"
              vacio="Todo el equipo"
              required={false}
              opciones={personas.map(({ id, nombre, centro }) => ({ valor: id, texto: `${nombre}, ${centro.nombre}` }))}
              valor={filtro.persona}
              alCambiar={(persona) => setFiltro((previo) => ({ ...previo, persona }))}
            />
            <label className="casilla">
              <input
                type="checkbox"
                checked={filtro.revisar}
                onChange={({ target }) => setFiltro((previo) => ({ ...previo, revisar: target.checked }))}
              />{" "}
              Solo con incidencias o fuera del parque
            </label>
            <Jornadas filtro={filtro} zona={empresa.zonaHoraria} />
          </>
        )}
      </ConDatos>
    </>
  );
}

function Jornadas({ filtro, zona }: { filtro: FiltroCumplimiento; zona: string }) {
  const cumplimiento = useCumplimiento(filtro);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, error, fetchNextPage } = cumplimiento;
  return (
    <ConDatos consultas={[cumplimiento]}>
      {({ pages }) => {
        const jornadas = pages.flatMap((pagina) => pagina.jornadas);
        return (
          <>
            {jornadas.length === 0 ? (
              <p className="ayuda">No hay jornadas que mostrar.</p>
            ) : (
              <ul className="bandeja" aria-label="Jornadas">
                {jornadas.map((jornada) => (
                  <Fila key={jornada.id} jornada={jornada} zona={zona} />
                ))}
              </ul>
            )}
            {isFetchNextPageError && <AvisoError error={error} />}
            {hasNextPage && (
              <button
                type="button"
                className="boton boton-secundario"
                aria-disabled={isFetchingNextPage}
                onClick={() => !isFetchingNextPage && void fetchNextPage()}
              >
                {isFetchingNextPage ? "Cargando…" : "Ver más"}
              </button>
            )}
          </>
        );
      }}
    </ConDatos>
  );
}

function Fila({ jornada, zona }: { jornada: JornadaDelEquipo; zona: string }) {
  const { empleado, parque, entradaEn, salidaEn, programada, minutosExtra } = jornada;
  return (
    <li>
      <p>
        <strong>{empleado.nombre}</strong>
        <br />
        {tramo(entradaEn, salidaEn, zona)}
        {salidaEn && ` (${duracion(minutosEntre(entradaEn, salidaEn))})`}
        <br />
        {parque.nombre}
        <br />
        {programada ? `Horario: ${hora(programada.entrada, zona)} – ${hora(programada.salida, zona)}` : "Sin horario ese día"}
        {minutosExtra > 0 && (
          <>
            <br />
            Tiempo extra: {minutosLegibles(minutosExtra)}
          </>
        )}
      </p>
      <Senales jornada={jornada} />
    </li>
  );
}
