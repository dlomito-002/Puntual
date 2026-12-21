import type { Rol } from "@carrousel/esquemas";
import { Link } from "react-router";
import { Insignia } from "../componentes/Insignia.js";
import { Titulo } from "../componentes/Titulo.js";
import { RUTAS } from "../rutas.js";
import { usePendientes } from "./consultas.js";

/** Lo que gestiona el admin. Va en su propia pantalla: en la barra del móvil no cabe todo. */
export function Equipo({ rol }: { rol: Rol }) {
  const { altas, aprobaciones } = usePendientes();
  const secciones = [
    { ruta: RUTAS.aprobaciones, texto: "Aprobar horas extras", pendientes: aprobaciones },
    { ruta: RUTAS.altas, texto: "Altas", pendientes: altas },
    { ruta: RUTAS.cumplimiento, texto: "Cumplimiento", pendientes: 0 },
    { ruta: RUTAS.reporte, texto: "Reporte de horas extras", pendientes: 0 },
    { ruta: RUTAS.horarios, texto: "Horarios", pendientes: 0 },
    { ruta: RUTAS.invitaciones, texto: "Invitar", pendientes: 0 },
    ...(rol === "superadmin"
      ? [
          { ruta: RUTAS.parques, texto: "Parques", pendientes: 0 },
          { ruta: RUTAS.personas, texto: "Personas", pendientes: 0 },
          { ruta: RUTAS.empresa, texto: "Configuración de la empresa", pendientes: 0 },
        ]
      : []),
  ];
  return (
    <>
      <Titulo>Equipo</Titulo>
      <ul className="secciones">
        {secciones.map(({ ruta, texto, pendientes }) => (
          <li key={ruta}>
            <Link to={ruta}>
              {texto} <Insignia cantidad={pendientes} />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Para el menú: se ve desde cualquier pantalla que hay algo por resolver. */
export function PendientesDelEquipo() {
  const { altas, aprobaciones } = usePendientes();
  return <Insignia cantidad={altas + aprobaciones} />;
}
