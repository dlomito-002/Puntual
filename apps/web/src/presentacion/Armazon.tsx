import { esAdmin, type Rol } from "@carrousel/esquemas";
import { NavLink, Outlet } from "react-router";
import { PendientesDelEquipo } from "./admin/Equipo.js";
import { Icono, type NombreIcono } from "./componentes/Icono.js";
import { Marca } from "./componentes/Marca.js";
import { RUTAS } from "./rutas.js";
import { seVeOscuro, useTema } from "./tema.js";

interface Seccion {
  ruta: string;
  texto: string;
  icono: NombreIcono;
  soloAdmin?: boolean;
}

const SECCIONES: readonly Seccion[] = [
  { ruta: RUTAS.inicio, texto: "Inicio", icono: "inicio" },
  { ruta: RUTAS.marcar, texto: "Marcar", icono: "marcar" },
  { ruta: RUTAS.horasExtras, texto: "Extras", icono: "extras" },
  { ruta: RUTAS.equipo, texto: "Equipo", icono: "equipo", soloAdmin: true },
  { ruta: RUTAS.perfil, texto: "Perfil", icono: "perfil" },
];

/** D: barra inferior en el móvil y menú lateral en pantallas anchas (lo decide el CSS). */
export function Armazon({ rol }: { rol: Rol }) {
  const { tema, elegir } = useTema();
  const oscuro = seVeOscuro(tema);
  return (
    <div className="armazon">
      <header className="cabecera">
        <Marca />
        <button
          type="button"
          className="boton-icono"
          aria-label={oscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
          onClick={() => elegir(oscuro ? "claro" : "oscuro")}
        >
          <Icono nombre={oscuro ? "sol" : "luna"} />
        </button>
      </header>
      <nav className="menu" aria-label="Secciones">
        {SECCIONES.filter(({ soloAdmin }) => !soloAdmin || esAdmin(rol)).map(({ ruta, texto, icono }) => (
          <NavLink key={ruta} to={ruta} end={ruta === RUTAS.inicio}>
            <Icono nombre={icono} />
            <span>{texto}</span> {ruta === RUTAS.equipo && <PendientesDelEquipo />}
          </NavLink>
        ))}
      </nav>
      <main className="contenido">
        <Outlet />
      </main>
    </div>
  );
}
