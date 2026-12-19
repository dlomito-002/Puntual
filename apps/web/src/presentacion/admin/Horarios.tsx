import type { PersonaDelEquipo } from "@carrousel/esquemas";
import { useState } from "react";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { coincide, nombreCentro } from "../formato.js";
import { useEquipo } from "../horarios/consultas.js";
import { EditarHorario } from "./EditarHorario.js";

/** C5: elegir a quién se le cambia el horario. */
export function Horarios() {
  const equipo = useEquipo();
  const [elegida, setElegida] = useState<PersonaDelEquipo | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [resultado, setResultado] = useState<string | null>(null);

  if (elegida) {
    return (
      <EditarHorario
        persona={elegida}
        alTerminar={() => {
          setResultado(`Guardaste el horario de ${elegida.nombre}.`);
          setElegida(null);
        }}
        alVolver={() => setElegida(null)}
      />
    );
  }
  return (
    <>
      <Titulo>Horarios</Titulo>
      {resultado && <Aviso tipo="exito">{resultado}</Aviso>}
      <ConDatos consultas={[equipo]}>
        {(personas) => (
          <>
            <Campo
              etiqueta="Buscar por nombre"
              type="search"
              autoComplete="off"
              required={false}
              valor={busqueda}
              alCambiar={setBusqueda}
            />
            <Personas
              personas={personas.filter(({ nombre }) => coincide(nombre, busqueda))}
              alElegir={(persona) => {
                setResultado(null);
                setElegida(persona);
              }}
            />
          </>
        )}
      </ConDatos>
    </>
  );
}

interface PropiedadesPersonas {
  personas: readonly PersonaDelEquipo[];
  alElegir: (persona: PersonaDelEquipo) => void;
}

/** Siempre está al menos el propio admin: una lista vacía es que la búsqueda no encuentra a nadie. */
function Personas({ personas, alElegir }: PropiedadesPersonas) {
  if (personas.length === 0) {
    return <p className="ayuda">Nadie de tu equipo se llama así.</p>;
  }
  return (
    <ul className="secciones" aria-label="Personas">
      {personas.map((persona) => (
        <li key={persona.id}>
          <button type="button" onClick={() => alElegir(persona)}>
            <span>
              {persona.nombre}
              <span className="ayuda">{nombreCentro(persona.centro)}</span>
            </span>
            <DiasConTurno dias={persona.diasConHorario} />
          </button>
        </li>
      ))}
    </ul>
  );
}

const DiasConTurno = ({ dias }: { dias: number }) =>
  dias === 0 ? (
    <strong className="fuera">Sin horario</strong>
  ) : (
    <span className="ayuda">{dias === 1 ? "1 día con turno" : `${dias} días con turno`}</span>
  );
