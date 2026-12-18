import type { MensajeCorreo } from "../correo/correo.js";

/** Avisa al dueño del correo de que Google ya abre su cuenta. */
export function correoGoogleVinculado(de: string, para: string, sinContrasena: boolean): MensajeCorreo {
  const detalle = sinContrasena
    ? [
        "Como el correo de la cuenta no estaba verificado, quitamos su contraseña y cerramos sus sesiones.",
        "Si quieres volver a entrar con contraseña, fija una con \"¿Olvidaste tu contraseña?\".",
      ]
    : ["Tu contraseña sigue funcionando igual que antes."];
  return {
    de,
    para,
    asunto: "Ya puedes entrar en Carrousel con Google",
    texto: [
      "Hola:",
      "",
      "Se vinculó una cuenta de Google con este correo a tu cuenta de Carrousel.",
      ...detalle,
      "",
      "Si no fuiste tú, avisa a tu administrador.",
    ].join("\n"),
  };
}
