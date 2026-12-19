import { generatePath, Link } from "react-router";
import { dia } from "../formato.js";
import { RUTAS } from "../rutas.js";

interface Propiedades {
  jornada: { id: string; entradaEn: Date; ajustada: boolean };
  zona: string;
}

/** RN-20: si un admin corrigió las horas, aquí se ve qué cambió. */
export const EnlaceAjustes = ({ jornada: { id, entradaEn, ajustada }, zona }: Propiedades) =>
  ajustada && (
    <Link to={generatePath(RUTAS.ajustes, { id })} aria-label={`Ver ajustes de la jornada del ${dia(entradaEn, zona)}`}>
      Ver ajustes
    </Link>
  );
