import type { MensajeCorreo } from "../correo/correo.js";

/** Ruta de la app web que recibe el token y pide la nueva contraseña. */
export const RUTA_RESTABLECER = "/restablecer-contrasena";

export interface DatosCorreoRecuperacion {
  de: string;
  para: string;
  urlApp: string;
  token: string;
  minutos: number;
}

/**
 * El token va en el fragmento (#): el navegador no lo envía al servidor web ni
 * en el Referer. No se incluye el nombre de la cuenta: lo eligió quien la
 * registró, que puede no ser el dueño del correo.
 */
export function correoRecuperacion(datos: DatosCorreoRecuperacion): MensajeCorreo {
  const enlace = `${datos.urlApp}${RUTA_RESTABLECER}#token=${datos.token}`;
  return {
    de: datos.de,
    para: datos.para,
    asunto: "Restablece tu contraseña de Carrousel",
    texto: [
      "Hola:",
      "",
      "Recibimos una solicitud para restablecer la contraseña de tu cuenta de Carrousel.",
      `Abre este enlace para elegir una nueva. Caduca en ${datos.minutos} minutos y solo sirve una vez:`,
      "",
      enlace,
      "",
      "Si no la pediste, ignora este correo: tu contraseña no cambia.",
    ].join("\n"),
  };
}

/** Aviso tras restablecer la contraseña: alerta al dueño del correo si no fue él. */
export function correoContrasenaCambiada(de: string, para: string): MensajeCorreo {
  return {
    de,
    para,
    asunto: "Tu contraseña de Carrousel cambió",
    texto: [
      "Hola:",
      "",
      "La contraseña de tu cuenta de Carrousel se acaba de restablecer y se cerraron todas sus sesiones.",
      "",
      "Si no fuiste tú, pide un enlace nuevo desde la pantalla de acceso con \"¿Olvidaste tu contraseña?\"",
      "y avisa a tu administrador.",
    ].join("\n"),
  };
}
