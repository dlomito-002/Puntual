import { z } from "zod";

/**
 * Respuestas de la API que usa la app (RNF-22). La app las valida al recibirlas
 * y `apps/api/test/contrato.test.ts` comprueba que la API real las cumple.
 * Son tolerantes a campos nuevos: una app instalada puede ir por detrás de la API.
 */
const instante = z.iso.datetime().transform((texto) => new Date(texto));
const rol = z.enum(["empleado", "admin"]);

/** A5: adónde enviar a la persona al abrir la app. */
export const esquemaEstado = z.discriminatedUnion("estado", [
  z.object({ estado: z.literal("sin_sesion") }),
  z.object({ estado: z.literal("sin_perfil") }),
  z.object({ estado: z.literal("perfil_inactivo") }),
  z.object({ estado: z.literal("empresa_inactiva") }),
  z.object({ estado: z.literal("activo"), rol }),
]);

export const esquemaGoogleDisponible = z.object({ disponible: z.boolean() });

export const esquemaMiSolicitud = z.object({
  id: z.uuid(),
  estado: z.enum(["pendiente", "aprobado", "rechazado"]),
  nombre: z.string(),
  puesto: z.string(),
  motivoRechazo: z.string().nullable(),
  creadaEn: instante,
});

/** A4: correo de la cuenta y última solicitud de alta. */
export const esquemaMiAlta = z.object({
  email: z.string(),
  emailVerificado: z.boolean(),
  solicitud: esquemaMiSolicitud.nullable(),
});

export const esquemaEnlaceCorreo = z.object({ estado: z.enum(["enviado", "ya_confirmado"]) });

/** C3: lo que ve la persona invitada antes de aceptar. */
export const esquemaInvitacionRecibida = z.object({
  empresa: z.string(),
  email: z.string(),
  nombre: z.string(),
  rol,
  requiereContrasena: z.boolean(),
});

/** A6. */
export const esquemaMiPerfil = z.object({
  id: z.uuid(),
  email: z.string(),
  nombreCompleto: z.string(),
  rol,
  empresa: z.object({ id: z.uuid(), nombre: z.string(), zonaHoraria: z.string() }),
});

export type Estado = z.infer<typeof esquemaEstado>;
export type MiSolicitud = z.infer<typeof esquemaMiSolicitud>;
export type MiAlta = z.infer<typeof esquemaMiAlta>;
export type InvitacionRecibida = z.infer<typeof esquemaInvitacionRecibida>;
export type MiPerfil = z.infer<typeof esquemaMiPerfil>;
