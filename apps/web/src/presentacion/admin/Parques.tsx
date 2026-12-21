import type { ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { useState } from "react";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { coincide, nombreCentro } from "../formato.js";
import { useParquesEmpresa } from "./consultas.js";
import { EditarParque } from "./EditarParque.js";
import { NuevoParque } from "./NuevoParque.js";

type Pantalla = { tipo: "lista" } | { tipo: "nuevo" } | { tipo: "editar"; id: string; mensaje: string | null };

const LISTA: Pantalla = { tipo: "lista" };
const NUEVO: Pantalla = { tipo: "nuevo" };
const CREADO = "Creaste el parque. Si más centros tienen que marcar aquí, habilítalos abajo.";

/** C6: los parques de la empresa, para crearlos y editarlos. */
export function Parques() {
  const parques = useParquesEmpresa();
  const [pantalla, setPantalla] = useState<Pantalla>(LISTA);
  const [busqueda, setBusqueda] = useState("");
  const [resultado, setResultado] = useState<string | null>(null);
  const abrir = (siguiente: Pantalla): void => {
    setResultado(null);
    setPantalla(siguiente);
  };

  if (pantalla.tipo === "nuevo") {
    return <NuevoParque alCrear={({ id }) => abrir({ tipo: "editar", id, mensaje: CREADO })} alVolver={() => abrir(LISTA)} />;
  }
  // Se busca en la lista, y no se guarda el parque: así sigue lo que cambien otros mientras tanto.
  const elegido = pantalla.tipo === "editar" && parques.data?.find(({ id }) => id === pantalla.id);
  if (elegido && pantalla.tipo === "editar") {
    return (
      <EditarParque
        key={elegido.id}
        parque={elegido}
        mensaje={pantalla.mensaje}
        alTerminar={(mensaje) => {
          setResultado(mensaje);
          setPantalla(LISTA);
        }}
        alVolver={() => abrir(LISTA)}
      />
    );
  }
  return (
    <>
      <Titulo>Parques</Titulo>
      {resultado && <Aviso tipo="exito">{resultado}</Aviso>}
      <button type="button" className="boton" onClick={() => abrir(NUEVO)}>
        Nuevo parque
      </button>
      <ConDatos consultas={[parques]}>
        {(todos) => (
          <Lista
            parques={todos}
            busqueda={busqueda}
            alBuscar={setBusqueda}
            alElegir={(id) => abrir({ tipo: "editar", id, mensaje: null })}
          />
        )}
      </ConDatos>
    </>
  );
}

interface PropiedadesLista {
  parques: readonly ParqueDeLaEmpresa[];
  busqueda: string;
  alBuscar: (busqueda: string) => void;
  alElegir: (id: string) => void;
}

function Lista({ parques, busqueda, alBuscar, alElegir }: PropiedadesLista) {
  if (parques.length === 0) {
    return <p>Todavía no hay parques. Crea el primero para que la gente pueda marcar.</p>;
  }
  const encontrados = parques.filter(({ nombre, codigo }) => coincide(nombre, busqueda) || coincide(codigo, busqueda));
  const desactivados = encontrados.filter(({ activo }) => !activo);
  return (
    <>
      <Campo
        etiqueta="Buscar por nombre o código"
        type="search"
        autoComplete="off"
        required={false}
        valor={busqueda}
        alCambiar={alBuscar}
      />
      {encontrados.length === 0 && <p className="ayuda">Ningún parque tiene ese nombre o código.</p>}
      <Filas nombre="Activos" parques={encontrados.filter(({ activo }) => activo)} alElegir={alElegir} />
      {desactivados.length > 0 && (
        <section>
          <h2>Desactivados</h2>
          <Filas nombre="Desactivados" parques={desactivados} alElegir={alElegir} />
        </section>
      )}
    </>
  );
}

/** «Norte (CC-1) y 2 centros más»: los adicionales que pueden marcar ahora. */
function centrosHabilitados({ centros }: ParqueDeLaEmpresa): string {
  const principal = centros.find((centro) => centro.principal);
  const otros = centros.filter((centro) => !centro.principal && centro.activo).length;
  const mas = otros === 0 ? "" : ` y ${otros} ${otros === 1 ? "centro más" : "centros más"}`;
  return `${principal ? nombreCentro(principal) : ""}${mas}`;
}

interface PropiedadesFilas {
  nombre: string;
  parques: readonly ParqueDeLaEmpresa[];
  alElegir: (id: string) => void;
}

const Filas = ({ nombre, parques, alElegir }: PropiedadesFilas) =>
  parques.length > 0 && (
    <ul className="secciones" aria-label={nombre}>
      {parques.map((parque) => (
        <li key={parque.id}>
          <button type="button" onClick={() => alElegir(parque.id)}>
            <span>
              {parque.nombre}
              <span className="ayuda">{parque.codigo}</span>
            </span>
            <span className="ayuda">{centrosHabilitados(parque)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
