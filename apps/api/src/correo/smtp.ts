import { createTransport } from "nodemailer";
import type { MensajeCorreo, TransporteCorreo } from "./correo.js";

/** Nombre visible del remitente en los correos del sistema. */
const NOMBRE_REMITENTE = "Carrousel";
/** Corta conexiones colgadas: el envío va en segundo plano, pero no debe acumularse. */
const ESPERA_MAXIMA_MS = 15_000;
const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * smtp:// fuera de la máquina local exige STARTTLS: sin él, un atacante en la
 * red podría quitar el cifrado y leer el token y las credenciales (M3).
 * smtps:// ya va cifrado desde el principio.
 */
export function exigeStartTls(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return protocol === "smtp:" && !HOSTS_LOCALES.has(hostname);
}

/** Transporte SMTP a partir de una URL smtp:// o smtps:// (con credenciales si las hay). */
export function transporteSmtp(url: string): TransporteCorreo {
  const transporte = createTransport({
    url,
    requireTLS: exigeStartTls(url),
    connectionTimeout: ESPERA_MAXIMA_MS,
    greetingTimeout: ESPERA_MAXIMA_MS,
    socketTimeout: ESPERA_MAXIMA_MS,
  });
  return {
    async enviar(mensaje: MensajeCorreo): Promise<void> {
      // Dirección como objeto y sobre explícito: nodemailer no vuelve a
      // interpretar el texto del correo como una lista de destinatarios (L3).
      await transporte.sendMail({
        from: { name: NOMBRE_REMITENTE, address: mensaje.de },
        to: { name: "", address: mensaje.para },
        envelope: { from: mensaje.de, to: [mensaje.para] },
        subject: mensaje.asunto,
        text: mensaje.texto,
      });
    },
  };
}
