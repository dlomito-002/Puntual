import type { FastifyReply } from "fastify";
import { z } from "zod";
import { nombreCookie } from "../comun/nombre-cookie.js";

export const nombreCookieGoogle = (segura: boolean): string => nombreCookie("carrousel_google", segura);
/** Tiempo para completar el acceso en la página de Google. */
const VIGENCIA_SEGUNDOS = 600;

/** SHA-256 en base64url, sin relleno (reto PKCE S256 de la app móvil). */
export const esquemaReto = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const esquemaAcceso = z.strictObject({
  estado: z.string().min(1),
  nonce: z.string().min(1),
  verificador: z.string().min(1),
  /** Reto de la app móvil; null si el acceso es desde la web. */
  reto: esquemaReto.nullable(),
});

export type AccesoEnCurso = z.infer<typeof esquemaAcceso>;

/**
 * Ata el retorno de Google al navegador que empezó el acceso (CSRF de login).
 * SameSite=Lax: el retorno es una navegación GET desde google.com.
 */
export function guardarAcceso(respuesta: FastifyReply, acceso: AccesoEnCurso, segura: boolean): void {
  void respuesta.setCookie(nombreCookieGoogle(segura), Buffer.from(JSON.stringify(acceso)).toString("base64url"), {
    httpOnly: true,
    secure: segura,
    sameSite: "lax",
    path: "/",
    maxAge: VIGENCIA_SEGUNDOS,
  });
}

export function leerAcceso(valorCookie: string | undefined): AccesoEnCurso | null {
  if (!valorCookie) {
    return null;
  }
  try {
    const resultado = esquemaAcceso.safeParse(JSON.parse(Buffer.from(valorCookie, "base64url").toString("utf8")));
    return resultado.success ? resultado.data : null;
  } catch {
    // No es JSON: la cookie no la puso esta API.
    return null;
  }
}

export function borrarAcceso(respuesta: FastifyReply, segura: boolean): void {
  void respuesta.clearCookie(nombreCookieGoogle(segura), { httpOnly: true, secure: segura, sameSite: "lax", path: "/" });
}
