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

export type DatosSalida = z.infer<typeof esquemaSalida>;
export type DatosEntrada = z.infer<typeof esquemaEntrada>;
