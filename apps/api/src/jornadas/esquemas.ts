import { MOTIVO_AJUSTE_MAXIMO } from "@carrousel/esquemas";
import { z } from "zod";
import { instante, textoLibre } from "../autenticacion/esquemas.js";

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

const VERSION_MAXIMA = 100;

/** C4. La hora que no viene se queda como está. Si el ajuste vale lo decide la base de datos. */
export const esquemaAjustar = z.strictObject({
  version: z.string().max(VERSION_MAXIMA),
  entradaEn: instante.optional(),
  salidaEn: instante.optional(),
  motivo: textoLibre(1, MOTIVO_AJUSTE_MAXIMO),
});

export const esquemaIdJornada = z.uuid();

export type DatosAjuste = z.infer<typeof esquemaAjustar>;
export type FiltroCumplimiento = z.infer<typeof esquemaFiltroCumplimiento>;
export type DatosSalida = z.infer<typeof esquemaSalida>;
export type DatosEntrada = z.infer<typeof esquemaEntrada>;
