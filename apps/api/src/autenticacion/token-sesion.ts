import { createHash } from "node:crypto";

export const NOMBRE_COOKIE_SESION = "carrousel_sesion";

/** Bytes de entropía de un token de sesión. */
export const BYTES_TOKEN = 32;

/**
 * Convierte el valor de la cookie (base64url) en el SHA-256 que se guarda.
 * Devuelve null si el valor no tiene el formato esperado.
 */
export function hashDelToken(valorCookie: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(valorCookie)) {
    return null;
  }
  const token = Buffer.from(valorCookie, "base64url");
  if (token.length !== BYTES_TOKEN) {
    return null;
  }
  return createHash("sha256").update(token).digest();
}
