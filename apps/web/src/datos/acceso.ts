import {
  type Estado,
  esquemaEnlaceCorreo,
  esquemaEstado,
  esquemaGoogleDisponible,
  esquemaInvitacionRecibida,
  esquemaMiAlta,
  esquemaMiPerfil,
  esquemaMiSolicitud,
  type InvitacionRecibida,
  type MiAlta,
  type MiPerfil,
  type MiSolicitud,
} from "@carrousel/esquemas";
import { z } from "zod";
import { pedir, RUTA_API } from "./cliente.js";

/** Respuestas cuyo contenido no hace falta: basta con que la API diga que sí. */
const hecho = z.unknown();

/** Se abre navegando, no con fetch: lleva a la página de Google. */
export const URL_ACCESO_GOOGLE = `${RUTA_API}/auth/google`;

export const consultarEstado = (): Promise<Estado> => pedir(esquemaEstado, "GET", "/auth/estado");

export const consultarGoogle = async (): Promise<boolean> =>
  (await pedir(esquemaGoogleDisponible, "GET", "/auth/google/disponible")).disponible;

export const iniciarSesion = (datos: { email: string; contrasena: string }): Promise<Estado> =>
  pedir(esquemaEstado, "POST", "/auth/login", datos);

export const registrar = (datos: { email: string; contrasena: string; nombre: string }): Promise<Estado> =>
  pedir(esquemaEstado, "POST", "/auth/registro", datos);

export const cerrarSesion = (): Promise<unknown> => pedir(hecho, "POST", "/auth/logout");

export const pedirRecuperacion = (email: string): Promise<unknown> => pedir(hecho, "POST", "/auth/recuperacion", { email });

export const restablecerContrasena = (datos: { token: string; contrasena: string }): Promise<unknown> =>
  pedir(hecho, "POST", "/auth/recuperacion/confirmar", datos);

export const cambiarContrasena = (datos: { actual: string; nueva: string }): Promise<unknown> =>
  pedir(hecho, "POST", "/auth/contrasena", datos);

export const consultarInvitacion = (token: string): Promise<InvitacionRecibida> =>
  pedir(esquemaInvitacionRecibida, "POST", "/auth/invitacion/consultar", { token });

export const aceptarInvitacion = (datos: { token: string; contrasena?: string }): Promise<Estado> =>
  pedir(esquemaEstado, "POST", "/auth/invitacion/aceptar", datos);

export const consultarMiAlta = (): Promise<MiAlta> => pedir(esquemaMiAlta, "GET", "/auth/alta");

export const solicitarAlta = (datos: { codigoEmpresa: string; nombre: string; puesto: string }): Promise<MiSolicitud> =>
  pedir(esquemaMiSolicitud, "POST", "/auth/alta", datos);

export const pedirEnlaceCorreo = async (): Promise<"enviado" | "ya_confirmado"> =>
  (await pedir(esquemaEnlaceCorreo, "POST", "/auth/correo/enlace")).estado;

export const confirmarCorreo = (token: string): Promise<unknown> => pedir(hecho, "POST", "/auth/correo/confirmar", { token });

export const consultarMiPerfil = (): Promise<MiPerfil> => pedir(esquemaMiPerfil, "GET", "/yo");
