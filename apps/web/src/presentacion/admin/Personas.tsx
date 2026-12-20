import type { Persona } from "@carrousel/esquemas";
import { useState } from "react";
import { Link } from "react-router";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { coincide, nombreCentro } from "../formato.js";
import { NOMBRE_ROL } from "../roles.js";
import { RUTAS } from "../rutas.js";
import { usePersonas } from "./consultas.js";
import { EditarPersona } from "./EditarPersona.js";

/** C9: elegir a quién se le cambia el rol, el centro o el acceso. */
export function Personas() {
  const personas = usePersonas();
  const perfil = useMiPerfil();
  const [elegidaId, setElegida] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [resultado, setResultado] = useState<string | null>(null);

  // Se busca en la lista, y no se guarda la persona: así sigue lo que cambien otros mientras tanto.
  const elegida = personas.data?.find(({ id }) => id === elegidaId);
  if (elegida) {
    return (
      <EditarPersona
        persona={elegida}
        alTerminar={(mensaje) => {
          setResultado(mensaje);
          setElegida(null);
        }}
        alVolver={() => setElegida(null)}
      />
    );
  }
  return (
    <>
      <Titulo>Personas</Titulo>
      {resultado && <Aviso tipo="exito">{resultado}</Aviso>}
      <ConDatos consultas={[personas, perfil]}>
        {(todas, yo) => (
          <Lista
            personas={todas.filter(({ id }) => id !== yo.id)}
            busqueda={busqueda}
            alBuscar={setBusqueda}
            alElegir={(persona) => {
              setResultado(null);
              setElegida(persona.id);
            }}
          />
        )}
      </ConDatos>
    </>
  );
}

interface PropiedadesLista {
  personas: readonly Persona[];
  busqueda: string;
  alBuscar: (busqueda: string) => void;
  alElegir: (persona: Persona) => void;
}

function Lista({ personas, busqueda, alBuscar, alElegir }: PropiedadesLista) {
  if (personas.length === 0) {
    return (
      <p>
        Todavía no hay nadie más en la empresa. <Link to={RUTAS.invitaciones}>Invitar</Link>
      </p>
    );
  }
  const encontradas = personas.filter(({ nombre, email }) => coincide(nombre, busqueda) || coincide(email, busqueda));
  const deBaja = encontradas.filter(({ activo }) => !activo);
  return (
    <>
      <p className="ayuda">
        No apareces en la lista: nadie cambia su propio rol, centro o acceso. Si hace falta, pídeselo a otro super
        administrador.
      </p>
      <Campo
        etiqueta="Buscar por nombre o correo"
        type="search"
        autoComplete="off"
        required={false}
        valor={busqueda}
        alCambiar={alBuscar}
      />
      {encontradas.length === 0 && <p className="ayuda">Nadie tiene ese nombre o correo.</p>}
      <Filas nombre="Activas" personas={encontradas.filter(({ activo }) => activo)} alElegir={alElegir} />
      {deBaja.length > 0 && (
        <section>
          <h2>De baja</h2>
          <Filas nombre="De baja" personas={deBaja} alElegir={alElegir} />
        </section>
      )}
    </>
  );
}

interface PropiedadesFilas {
  nombre: string;
  personas: readonly Persona[];
  alElegir: (persona: Persona) => void;
}

const Filas = ({ nombre, personas, alElegir }: PropiedadesFilas) =>
  personas.length > 0 && (
    <ul className="secciones" aria-label={nombre}>
      {personas.map((persona) => (
        <li key={persona.id}>
          <button type="button" onClick={() => alElegir(persona)}>
            <span>
              {persona.nombre}
              <span className="ayuda">{nombreCentro(persona.centro)}</span>
            </span>
            <span className="ayuda">{NOMBRE_ROL[persona.rol]}</span>
          </button>
        </li>
      ))}
    </ul>
  );
