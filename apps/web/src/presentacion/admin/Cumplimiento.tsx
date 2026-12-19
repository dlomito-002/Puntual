import type { JornadaDelEquipo } from "@carrousel/esquemas";
import { useState } from "react";
import { useSearchParams } from "react-router";
import type { FiltroCumplimiento } from "../../datos/jornadas.js";
import { Aviso, AvisoError } from "../componentes/Aviso.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Selector } from "../componentes/Selector.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { duracion, hora, minutosEntre, minutosLegibles, tramo } from "../formato.js";
import { useEquipo } from "../horarios/consultas.js";
import { EnlaceAjustes } from "../jornadas/EnlaceAjustes.js";
import { Senales } from "../jornadas/Senales.js";
import { AjustarJornada } from "./AjustarJornada.js";
import { useCumplimiento } from "./consultas.js";

/** C4: las jornadas del equipo frente a su horario. */
export function Cumplimiento() {
  const perfil = useMiPerfil();
  const equipo = useEquipo();
  const [pedido, setFiltro] = useFiltro();
  // Se guarda entera: la lista puede cambiar mientras el admin escribe.
  const [ajustando, setAjustando] = useState<JornadaDelEquipo | null>(null);
  const [resultado, setResultado] = useState<string | null>(null);

  if (ajustando && perfil.data) {
    return (
      <AjustarJornada
        jornada={ajustando}
        zona={perfil.data.empresa.zonaHoraria}
        alTerminar={() => {
          setResultado(`Ajustaste la jornada de ${ajustando.empleado.nombre}.`);
          setAjustando(null);
        }}
        alVolver={() => setAjustando(null)}
      />
    );
  }
  return (
    <>
      <Titulo>Cumplimiento</Titulo>
      {resultado && <Aviso tipo="exito">{resultado}</Aviso>}
      <ConDatos consultas={[perfil, equipo]}>
        {({ empresa }, personas) => {
          // La dirección puede nombrar a alguien que ya no está en el equipo.
          const filtro = personas.some(({ id }) => id === pedido.persona) ? pedido : { ...pedido, persona: "" };
          return (
            <>
              <Selector
                etiqueta="Persona"
                vacio="Todo el equipo"
                required={false}
                opciones={personas.map(({ id, nombre, centro }) => ({ valor: id, texto: `${nombre}, ${centro.nombre}` }))}
                valor={filtro.persona}
                alCambiar={(persona) => setFiltro({ ...filtro, persona })}
              />
              <label className="casilla">
                <input
                  type="checkbox"
                  checked={filtro.revisar}
                  onChange={({ target }) => setFiltro({ ...filtro, revisar: target.checked })}
                />{" "}
                Solo con incidencias o fuera del parque
              </label>
              <Jornadas
                filtro={filtro}
                zona={empresa.zonaHoraria}
                alAjustar={(jornada) => {
                  setResultado(null);
                  setAjustando(jornada);
                }}
              />
            </>
          );
        }}
      </ConDatos>
    </>
  );
}

/** En la dirección, para que siga puesto al volver de un historial. */
function useFiltro(): [FiltroCumplimiento, (nuevo: FiltroCumplimiento) => void] {
  const [parametros, setParametros] = useSearchParams();
  return [
    { persona: parametros.get("persona") ?? "", revisar: parametros.get("revisar") === "true" },
    ({ persona, revisar }) =>
      setParametros({ ...(persona && { persona }), ...(revisar && { revisar: "true" }) }, { replace: true }),
  ];
}

interface PropiedadesJornadas {
  filtro: FiltroCumplimiento;
  zona: string;
  alAjustar: (jornada: JornadaDelEquipo) => void;
}

function Jornadas({ filtro, zona, alAjustar }: PropiedadesJornadas) {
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
                  <Fila key={jornada.id} jornada={jornada} zona={zona} alAjustar={() => alAjustar(jornada)} />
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

function Fila({ jornada, zona, alAjustar }: { jornada: JornadaDelEquipo; zona: string; alAjustar: () => void }) {
  const { empleado, parque, entradaEn, salidaEn, programada, minutosExtra } = jornada;
  const cuando = tramo(entradaEn, salidaEn, zona);
  return (
    <li>
      <p>
        <strong>{empleado.nombre}</strong>
        <br />
        {cuando}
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
      <div className="acciones">
        <button
          type="button"
          className="boton boton-secundario"
          aria-label={`Ajustar la jornada de ${empleado.nombre}, ${cuando}`}
          onClick={alAjustar}
        >
          Ajustar
        </button>
        <EnlaceAjustes jornada={jornada} zona={zona} />
      </div>
    </li>
  );
}
