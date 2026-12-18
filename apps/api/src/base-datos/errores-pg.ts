export const VIOLACION_UNICA = "23505";
export const VIOLACION_CHECK = "23514";

const campo = (error: unknown, nombre: "code" | "constraint"): unknown =>
  typeof error === "object" && error !== null ? (error as Record<string, unknown>)[nombre] : undefined;

export const codigoDe = (error: unknown): unknown => campo(error, "code");

/** Regla que incumplió la escritura, si el error es de una regla (CHECK o RAISE con CONSTRAINT). */
export function reglaIncumplida(error: unknown): string | undefined {
  const restriccion = campo(error, "constraint");
  return codigoDe(error) === VIOLACION_CHECK && typeof restriccion === "string" ? restriccion : undefined;
}
