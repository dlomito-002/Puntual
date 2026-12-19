import { TOLERANCIA_MAXIMA_MIN } from "@carrousel/esquemas";
import { z } from "zod";

/** «HH:MM», de 00:00 a 23:59. */
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const tolerancia = z.int().min(0).max(TOLERANCIA_MAXIMA_MIN);

const turno = z
  .strictObject({
    dia: z.int().min(1).max(7),
    entrada: hora,
    salida: hora,
    toleranciaEntrada: tolerancia,
    toleranciaSalida: tolerancia,
  })
  .refine(({ entrada, salida }) => entrada !== salida);

/** C5: la semana entera. Los días que no vienen se quedan sin horario. */
export const esquemaGuardarHorario = z.strictObject({
  dias: z.array(turno).refine((dias) => new Set(dias.map(({ dia }) => dia)).size === dias.length),
});

export const esquemaIdPersona = z.uuid();

export type Turno = z.infer<typeof turno>;
