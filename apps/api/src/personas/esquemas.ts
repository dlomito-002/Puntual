import { ROLES } from "@carrousel/esquemas";
import { z } from "zod";

export const esquemaIdPersona = z.uuid();

/** C9. Lo que no se envía se queda como está. */
export const esquemaCambiarPersona = z.strictObject({
  rol: z.enum(ROLES).optional(),
  centroCostoId: z.uuid().optional(),
  activo: z.boolean().optional(),
});

export type CambiosPersona = z.infer<typeof esquemaCambiarPersona>;
