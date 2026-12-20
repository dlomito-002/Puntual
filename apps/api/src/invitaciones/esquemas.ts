import { ROLES } from "@carrousel/esquemas";
import { z } from "zod";
import { contrasenaNueva, email, nombrePersona, tokenEnlace } from "../autenticacion/esquemas.js";

export const esquemaInvitar = z.strictObject({
  email,
  nombre: nombrePersona,
  rol: z.enum(ROLES),
  centroCostoId: z.uuid(),
});

export const esquemaId = z.uuid();

export const esquemaConsultar = z.strictObject({ token: tokenEnlace });

/** La contraseña sobra si la cuenta ya tiene el correo verificado (lo dice "consultar"). */
export const esquemaAceptar = z.strictObject({ token: tokenEnlace, contrasena: contrasenaNueva.optional() });

export type DatosInvitacion = z.infer<typeof esquemaInvitar>;
