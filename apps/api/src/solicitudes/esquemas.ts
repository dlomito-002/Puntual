import { COMENTARIO_REVISION_MAXIMO, JUSTIFICACION_MAXIMA, JUSTIFICACION_MINIMA } from "@carrousel/esquemas";
import { z } from "zod";
import { instante, textoLibre } from "../autenticacion/esquemas.js";

/** B3. El rango lo valida la base de datos, que es quien lo garantiza. */
export const esquemaSolicitar = z.strictObject({
  parqueId: z.uuid(),
  centroCostoId: z.uuid(),
  inicio: instante,
  fin: instante,
  justificacion: textoLibre(JUSTIFICACION_MINIMA, JUSTIFICACION_MAXIMA),
  jornadaId: z.uuid().optional(),
});

/** C1. Un comentario en blanco es no comentar. */
export const esquemaRevisar = z.strictObject({
  comentario: textoLibre(0, COMENTARIO_REVISION_MAXIMO)
    .transform((texto) => texto || null)
    .default(null),
});

/** Postgres no tiene el año 0. */
const PRIMER_DIA = "0001-01-01";
const dia = z.iso.date().refine((fecha) => fecha >= PRIMER_DIA);

/** C8: días de la empresa, los dos incluidos. */
export const esquemaPeriodo = z.strictObject({ desde: dia, hasta: dia }).refine(({ desde, hasta }) => desde <= hasta);

export const esquemaIdSolicitud = z.uuid();

export type DatosSolicitud = z.infer<typeof esquemaSolicitar>;
