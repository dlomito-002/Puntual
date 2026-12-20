const MS_POR_MINUTO = 60_000;
const MS_POR_DIA = 86_400_000;
const DIAS_DETECCION = 14;
const MINUTOS_EXTRA_MINIMOS = 15;

export interface JornadaConExtra {
  id: string;
  entradaEn: Date;
  salidaEn: Date;
  /** RN-31: ya cuentan solo con horario y con la salida dentro de la geocerca. */
  minutosExtra: number;
}

/** Pendiente o aprobada. */
export interface SolicitudViva {
  jornadaId: string | null;
  inicio: Date;
  fin: Date;
}

interface Rango {
  inicio: Date;
  fin: Date;
}

export type HorasDetectadas<J extends JornadaConExtra> = J & Rango;

/** Las jornadas que terminaron antes ya no se proponen. */
export const inicioDeteccion = (ahora: Date): Date => new Date(ahora.getTime() - DIAS_DETECCION * MS_POR_DIA);

const duracionMs = ({ inicio, fin }: Rango): number => fin.getTime() - inicio.getTime();
const menor = (a: Date, b: Date): Date => (a < b ? a : b);
const mayor = (a: Date, b: Date): Date => (a > b ? a : b);

/** Lo que queda del rango antes y después de quitarle otro. Sin los vacíos, que se duplicarían con cada solicitud. */
const quitar = (rango: Rango, otro: Rango): Rango[] =>
  [
    { inicio: rango.inicio, fin: menor(rango.fin, otro.inicio) },
    { inicio: mayor(rango.inicio, otro.fin), fin: rango.fin },
  ].filter((resto) => duracionMs(resto) > 0);

/** El tramo más largo que no cubre ninguna solicitud. Solo uno: una jornada respalda una sola solicitud viva (RN-26). */
function sinPedir(rango: Rango, vivas: readonly SolicitudViva[]): Rango | undefined {
  const libres = vivas.reduce<Rango[]>((restos, viva) => restos.flatMap((resto) => quitar(resto, viva)), [rango]);
  return libres.toSorted((a, b) => duracionMs(b) - duracionMs(a))[0];
}

/**
 * RN-32: jornadas de una persona con horas extra que aún no ha solicitado, y
 * el rango que se propone, de la más reciente a la más antigua. Una solicitud
 * hecha por adelantado no está ligada a la jornada, pero también cuenta: lo que
 * cubre no se propone, porque el servidor lo rechazaría (RN-24).
 */
export function detectarHorasExtra<J extends JornadaConExtra>(
  jornadas: readonly J[],
  vivas: readonly SolicitudViva[],
  ahora: Date,
): HorasDetectadas<J>[] {
  const limite = inicioDeteccion(ahora);
  const ligadas = new Set(vivas.map(({ jornadaId }) => jornadaId));
  return jornadas
    .filter(({ id, salidaEn }) => salidaEn >= limite && !ligadas.has(id))
    .toSorted((a, b) => b.salidaEn.getTime() - a.salidaEn.getTime())
    .flatMap((jornada) => {
      const { entradaEn, salidaEn, minutosExtra } = jornada;
      const inicio = mayor(entradaEn, new Date(salidaEn.getTime() - minutosExtra * MS_POR_MINUTO));
      const propuesta = sinPedir({ inicio, fin: salidaEn }, vivas);
      return propuesta && duracionMs(propuesta) >= MINUTOS_EXTRA_MINIMOS * MS_POR_MINUTO ? [{ ...jornada, ...propuesta }] : [];
    });
}
