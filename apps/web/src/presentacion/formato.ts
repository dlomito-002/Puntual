import type { Incidencia, Jornada } from "@carrousel/esquemas";

const MS_POR_MINUTO = 60_000;
const MINUTOS_POR_HORA = 60;
const METROS_POR_KM = 1000;

/** «7 h 05 min». */
export function duracion(minutos: number): string {
  const enteros = Math.max(0, Math.floor(minutos));
  const resto = enteros % MINUTOS_POR_HORA;
  return `${Math.floor(enteros / MINUTOS_POR_HORA)} h ${String(resto).padStart(2, "0")} min`;
}

export const minutosEntre = (desde: Date, hasta: Date): number => (hasta.getTime() - desde.getTime()) / MS_POR_MINUTO;

/** Siempre en la zona de la empresa (RN-33), no en la del teléfono. */
export const hora = (instante: Date, zona: string): string =>
  new Intl.DateTimeFormat("es", { timeZone: zona, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instante);

export const dia = (instante: Date, zona: string): string =>
  new Intl.DateTimeFormat("es", { timeZone: zona, weekday: "short", day: "numeric", month: "short" }).format(instante);

/** «1 dic 2026», de «2026-12-01». */
export const fechaCorta = (fecha: string): string =>
  new Intl.DateTimeFormat("es", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(fecha));

/** Para cantidades que suelen ser cortas: «25 min», «1 h 15 min». */
export function minutosLegibles(minutos: number): string {
  if (minutos < 1) {
    return "menos de 1 min";
  }
  return minutos < MINUTOS_POR_HORA ? `${minutos} min` : duracion(minutos);
}

/** «lun, 14 dic, 18:00 – 20:30». El segundo día solo se escribe si es otro. */
export function tramo(inicio: Date, fin: Date | null, zona: string): string {
  const diaInicio = dia(inicio, zona);
  const diaFin = fin && dia(fin, zona);
  const hasta = fin ? `${diaFin === diaInicio ? "" : `${diaFin}, `}${hora(fin, zona)}` : "en curso";
  return `${diaInicio}, ${hora(inicio, zona)} – ${hasta}`;
}

export const nombreCentro = ({ nombre, codigo }: { nombre: string; codigo: string }): string => `${nombre} (${codigo})`;

/** Sin tildes ni mayúsculas, para buscar. */
const simplificar = (texto: string): string =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

export const coincide = (texto: string, busqueda: string): boolean => simplificar(texto).includes(simplificar(busqueda));

const NOMBRE_INCIDENCIA: Record<Incidencia["tipo"], string> = {
  llegada_tarde: "Llegada tarde",
  salida_temprana: "Salida temprana",
  parque_distinto: "Parque de otro centro de costo",
  gps_impreciso: "GPS impreciso",
};

/** RN-18: «Llegada tarde: 25 min». */
export function textoIncidencia({ tipo, minutos, detalle }: Incidencia): string {
  const cuanto = minutos === null ? "" : `: ${minutosLegibles(minutos)}`;
  return `${NOMBRE_INCIDENCIA[tipo]}${cuanto}${detalle ? ` (${detalle})` : ""}`;
}

/** Qué marcajes quedaron fuera del parque, si alguno. */
export function fueraDelParque({ entradaDentro, salidaDentro }: Jornada): string | null {
  const salidaFuera = salidaDentro === false;
  if (!entradaDentro && salidaFuera) {
    return "Entrada y salida fuera del parque";
  }
  if (!entradaDentro) {
    return "Entrada fuera del parque";
  }
  return salidaFuera ? "Salida fuera del parque" : null;
}

export const distancia = (metros: number): string =>
  Math.round(metros) < METROS_POR_KM
    ? `${Math.round(metros)} m`
    : `${(metros / METROS_POR_KM).toLocaleString("es", { maximumFractionDigits: 1 })} km`;
