import { localDesdeInstante } from "../tiempo/hora-local.js";

const MS_POR_MINUTO = 60_000;
const MINUTOS_POR_HORA = 60;
const LARGO_MES = "AAAA-MM".length;
const LARGO_FECHA = "AAAA-MM-DD".length;

export const NOMBRE_ESTADO_SOLICITUD = {
  pendiente: "Pendiente",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  cancelada: "Cancelada",
} as const;
export type EstadoSolicitud = keyof typeof NOMBRE_ESTADO_SOLICITUD;

export interface CentroDelReporte {
  id: string;
  codigo: string;
  nombre: string;
}

/** Una solicitud, tal como entra en el reporte (doc 02). */
export interface HorasExtra {
  empleado: { nombre: string };
  parque: { nombre: string };
  centro: CentroDelReporte;
  estado: EstadoSolicitud;
  inicio: Date;
  fin: Date;
  revisor: string | null;
}

/** Minutos por resolver y ya aprobados. */
export interface MinutosDelReporte {
  aprobadas: number;
  pendientes: number;
}

export interface TotalesHorasExtra extends MinutosDelReporte {
  /** Solo los centros con horas aprobadas o pendientes, por nombre. */
  porCentro: readonly (MinutosDelReporte & { centro: CentroDelReporte })[];
}

/** Minutos enteros: así los totales cuadran con la suma de lo que se lee en cada solicitud. */
export const minutosSolicitados = ({ inicio, fin }: Pick<HorasExtra, "inicio" | "fin">): number =>
  Math.floor((fin.getTime() - inicio.getTime()) / MS_POR_MINUTO);

function sumar(solicitudes: readonly HorasExtra[]): MinutosDelReporte {
  const minutosDe = (estado: EstadoSolicitud): number =>
    solicitudes.filter((s) => s.estado === estado).reduce((suma, s) => suma + minutosSolicitados(s), 0);
  return { aprobadas: minutosDe("aprobada"), pendientes: minutosDe("pendiente") };
}

/** C8: horas aprobadas y pendientes, en total y por centro de costo. */
export function totalesHorasExtra(solicitudes: readonly HorasExtra[]): TotalesHorasExtra {
  const cuentan = solicitudes.filter(({ estado }) => estado === "aprobada" || estado === "pendiente");
  const centros = new Map(cuentan.map(({ centro }) => [centro.id, centro]));
  const porCentro = [...centros.values()]
    .map((centro) => ({ centro, ...sumar(cuentan.filter((s) => s.centro.id === centro.id)) }))
    .sort((a, b) => a.centro.nombre.localeCompare(b.centro.nombre, "es") || a.centro.codigo.localeCompare(b.centro.codigo, "es"));
  return { ...sumar(cuentan), porCentro };
}

/** Sin ella, Excel no reconoce UTF-8 y estropea las tildes. */
const MARCA_UTF8 = "\uFEFF";
const FIN_DE_LINEA = "\r\n";
const CABECERA = [
  "Empleado",
  "Lugar",
  "Código del centro",
  "Centro de costo",
  "Estado",
  "Inicio",
  "Fin",
  "Horas",
  "Minutos",
  "Revisor",
];

/** Una hoja de cálculo ejecuta lo que empieza así. El apóstrofo lo convierte en texto. */
const sinFormula = (texto: string): string => (/^[=+\-@\t\r\n]/.test(texto) ? `'${texto}` : texto);

/** RFC 4180. */
const celda = (texto: string): string => (/[",\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto);

/**
 * C8: una fila por solicitud, con las horas en la zona de la empresa. «Minutos»
 * es la cantidad exacta; «Horas», la misma con dos decimales.
 */
export function csvHorasExtra(solicitudes: readonly HorasExtra[], zona: string): string {
  const fechaYHora = (instante: Date): string => localDesdeInstante(instante, zona).replace("T", " ");
  const filas = solicitudes.map((solicitud) => {
    const { empleado, parque, centro, estado, inicio, fin, revisor } = solicitud;
    const minutos = minutosSolicitados(solicitud);
    return [
      sinFormula(empleado.nombre),
      sinFormula(parque.nombre),
      sinFormula(centro.codigo),
      sinFormula(centro.nombre),
      NOMBRE_ESTADO_SOLICITUD[estado],
      fechaYHora(inicio),
      fechaYHora(fin),
      (minutos / MINUTOS_POR_HORA).toFixed(2),
      String(minutos),
      sinFormula(revisor ?? ""),
    ];
  });
  return MARCA_UTF8 + [CABECERA, ...filas].map((fila) => fila.map(celda).join(",") + FIN_DE_LINEA).join("");
}

/** Días primero y último, «AAAA-MM-DD». */
export interface Periodo {
  desde: string;
  hasta: string;
}

/** RN-33: el mes en curso en la zona de la empresa. */
export function mesDe(instante: Date, zona: string): Periodo {
  const mes = localDesdeInstante(instante, zona).slice(0, LARGO_MES);
  const [ano, numero] = mes.split("-").map(Number) as [number, number];
  // El día 0 del mes siguiente es el último de este.
  const ultimo = new Date(Date.UTC(ano, numero, 0)).toISOString().slice(0, LARGO_FECHA);
  return { desde: `${mes}-01`, hasta: ultimo };
}
