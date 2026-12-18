/** Jornada cerrada. Las abiertas no suman hasta que se marca la salida. */
export interface JornadaCerrada {
  entradaEn: Date;
  salidaEn: Date;
}

export interface PorPeriodo<T> {
  hoy: T;
  /** Desde el lunes. */
  semana: T;
  mes: T;
}

interface FechaLocal {
  ano: number;
  mes: number;
  dia: number;
}

const MS_POR_MINUTO = 60_000;
const MS_POR_DIA = 86_400_000;
const DIAS_POR_SEMANA = 7;

/** Milisegundos que la hora local de `zona` va por delante de UTC en ese instante. */
function desfase(instante: number, zona: string): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zona,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(instante);
  const valor = (tipo: Intl.DateTimeFormatPartTypes): number => Number(partes.find((p) => p.type === tipo)?.value);
  const local = Date.UTC(valor("year"), valor("month") - 1, valor("day"), valor("hour"), valor("minute"), valor("second"));
  return local - Math.floor(instante / 1000) * 1000;
}

/**
 * Primer instante de un día local. Date.UTC admite días fuera del mes (p. ej.
 * el 0 o el −3), así que sirve para retroceder. Con un cambio de hora cerca:
 * si la medianoche se repite vale la primera, y si no existe, el salto.
 */
function inicioDelDia({ ano, mes, dia }: FechaLocal, zona: string): Date {
  const medianoche = Date.UTC(ano, mes - 1, dia);
  const conDesfaseAnterior = medianoche - desfase(medianoche - MS_POR_DIA, zona);
  const conDesfasePosterior = medianoche - desfase(medianoche + MS_POR_DIA, zona);
  const validos = [conDesfaseAnterior, conDesfasePosterior].filter(
    (candidato) => candidato + desfase(candidato, zona) === medianoche,
  );
  return new Date(validos.length > 0 ? Math.min(...validos) : conDesfaseAnterior);
}

/** RN-33: comienzo de hoy, de la semana (lunes) y del mes en la zona de la empresa. */
export function iniciosDePeriodo(ahora: Date, zona: string): PorPeriodo<Date> {
  const local = new Date(ahora.getTime() + desfase(ahora.getTime(), zona));
  const hoy: FechaLocal = { ano: local.getUTCFullYear(), mes: local.getUTCMonth() + 1, dia: local.getUTCDate() };
  const diasDesdeLunes = (local.getUTCDay() + DIAS_POR_SEMANA - 1) % DIAS_POR_SEMANA;
  return {
    hoy: inicioDelDia(hoy, zona),
    semana: inicioDelDia({ ...hoy, dia: hoy.dia - diasDesdeLunes }, zona),
    mes: inicioDelDia({ ...hoy, dia: 1 }, zona),
  };
}

/**
 * B1: minutos trabajados en cada periodo hasta ahora. De cada jornada cuenta
 * solo la parte que cae dentro: un turno nocturno se reparte entre sus dos días.
 */
export function minutosPorPeriodo(jornadas: readonly JornadaCerrada[], ahora: Date, zona: string): PorPeriodo<number> {
  const minutosDesde = (inicio: Date): number => {
    const total = jornadas.reduce((suma, { entradaEn, salidaEn }) => {
      const desde = Math.max(entradaEn.getTime(), inicio.getTime());
      const hasta = Math.min(salidaEn.getTime(), ahora.getTime());
      return suma + Math.max(0, hasta - desde);
    }, 0);
    return Math.floor(total / MS_POR_MINUTO);
  };
  const { hoy, semana, mes } = iniciosDePeriodo(ahora, zona);
  return { hoy: minutosDesde(hoy), semana: minutosDesde(semana), mes: minutosDesde(mes) };
}
