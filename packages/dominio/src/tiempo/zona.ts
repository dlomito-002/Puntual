const MS_POR_DIA = 86_400_000;

/** C7: si se puede calcular con ella. Con una que Intl no conozca, fallarían todas las fechas. */
export function esZonaHoraria(zona: string): boolean {
  try {
    desfase(0, zona);
    return true;
  } catch {
    return false;
  }
}

/** Milisegundos que la hora local de `zona` va por delante de UTC en ese instante. */
export function desfase(instante: number, zona: string): number {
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
 * Instante en el que los relojes de `zona` marcan `local`, que es esa hora
 * escrita como si fuera UTC. Con un cambio de hora cerca (RNF-15): si se repite
 * vale la primera, y si no existe, la que le corresponde tras el salto.
 */
export function instanteEnZona(local: number, zona: string): Date {
  const conDesfaseAnterior = local - desfase(local - MS_POR_DIA, zona);
  const conDesfasePosterior = local - desfase(local + MS_POR_DIA, zona);
  const validos = [conDesfaseAnterior, conDesfasePosterior].filter(
    (candidato) => candidato + desfase(candidato, zona) === local,
  );
  return new Date(validos.length > 0 ? Math.min(...validos) : conDesfaseAnterior);
}
