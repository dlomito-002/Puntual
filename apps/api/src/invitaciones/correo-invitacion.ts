import { ENLACES } from "@carrousel/esquemas";
import type { MensajeCorreo } from "../correo/correo.js";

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
      `${datos.urlApp}${ENLACES.invitacion}#token=${datos.token}`,
      "",
      "Si no esperabas esta invitación, ignora este correo.",
    ].join("\n"),
  };
}
