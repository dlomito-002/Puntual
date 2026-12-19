import { z } from "zod";

/** Media circunferencia terrestre: una precisión peor no significa nada. */
const PRECISION_MAXIMA_METROS = 20_037_508;

/** Posición del GPS del dispositivo (RNF-13). La hora y el «dentro» los pone el servidor. */
const posicion = {
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  precisionMetros: z.number().min(0).max(PRECISION_MAXIMA_METROS),
};

export const esquemaSalida = z.strictObject(posicion);
export const esquemaEntrada = z.strictObject({ parqueId: z.uuid(), ...posicion });

/** Dónde se quedó la lista: los microsegundos (desde 1970) de una entrada y el id de su jornada. */
const cursor = z
  .string()
  .regex(/^\d{1,16}_[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/)
  .transform((texto) => {
    const [micros = "", id = ""] = texto.split("_");
    return { micros, id };
  });

/** C4. `revisar`: solo lo que tiene incidencias o marcajes fuera del parque. `antes`: el `siguiente` de la página anterior. */
export const esquemaFiltroCumplimiento = z.strictObject({
  persona: z.uuid().optional(),
  revisar: z.literal("true").optional(),
  antes: cursor.optional(),
});

export type FiltroCumplimiento = z.infer<typeof esquemaFiltroCumplimiento>;
export type DatosSalida = z.infer<typeof esquemaSalida>;
export type DatosEntrada = z.infer<typeof esquemaEntrada>;
