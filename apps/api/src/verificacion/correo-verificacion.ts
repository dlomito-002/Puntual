import type { MensajeCorreo } from "../correo/correo.js";

/** Pantalla de la app web que confirma el correo. Si no hay sesión, debe pedirla antes y conservar el token. */
const RUTA_CONFIRMAR = "/confirmar-correo";
export const ASUNTO_VERIFICACION = "Confirma tu correo de Carrousel";
/** Debe coincidir con verificacion_vigencia() en la base de datos. */
const HORAS_VIGENCIA = 24;

export interface DatosCorreoVerificacion {
  de: string;
  para: string;
  urlApp: string;
  token: string;
}

/** Sin el nombre de la cuenta: lo eligió quien la registró, que puede no ser el dueño del correo. */
export function correoVerificacion({ de, para, urlApp, token }: DatosCorreoVerificacion): MensajeCorreo {
  return {
    de,
    para,
    asunto: ASUNTO_VERIFICACION,
    texto: [
      "Hola:",
      "",
      "Se creó una cuenta de Carrousel con este correo.",
      `Abre este enlace con tu sesión iniciada para confirmarlo. Caduca en ${HORAS_VIGENCIA} horas:`,
      "",
      `${urlApp}${RUTA_CONFIRMAR}#token=${token}`,
      "",
      "Si no creaste la cuenta, ignora este correo.",
    ].join("\n"),
  };
}
