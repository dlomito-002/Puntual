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

export const distancia = (metros: number): string =>
  Math.round(metros) < METROS_POR_KM
    ? `${Math.round(metros)} m`
    : `${(metros / METROS_POR_KM).toLocaleString("es", { maximumFractionDigits: 1 })} km`;
