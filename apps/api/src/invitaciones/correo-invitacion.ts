import type { MensajeCorreo } from "../correo/correo.js";

/** Pantalla de la app web que recibe el token de la invitación. */
const RUTA_INVITACION = "/invitacion";
const MS_POR_DIA = 86_400_000;

export interface DatosCorreoInvitacion {
  de: string;
  para: string;
  urlApp: string;
  token: string;
  empresa: string;
  expira: Date;
}

/**
 * Sin el nombre que escribió el admin: es texto libre y el correo va a una
 * dirección que nadie ha confirmado. El de la empresa lo fija el sistema.
 */
export function correoInvitacion(datos: DatosCorreoInvitacion): MensajeCorreo {
  const dias = Math.round((datos.expira.getTime() - Date.now()) / MS_POR_DIA);
  return {
    de: datos.de,
    para: datos.para,
    asunto: "Te invitaron a Carrousel",
    texto: [
      "Hola:",
      "",
      `${datos.empresa} te invitó a Carrousel, su control de asistencia.`,
      `Abre este enlace para activar tu acceso. Caduca en ${dias} días y solo sirve una vez:`,
      "",
      `${datos.urlApp}${RUTA_INVITACION}#token=${datos.token}`,
      "",
      "Si no esperabas esta invitación, ignora este correo.",
    ].join("\n"),
  };
}
