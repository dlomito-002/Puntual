import type { FastifyReply } from "fastify";
import { NOMBRE_COOKIE_SESION } from "./token-sesion.js";

/**
 * Cookie de sesión: HttpOnly (el JavaScript de la página no la lee), Secure
 * fuera de desarrollo y SameSite=Lax. Junto con aceptar solo cuerpos JSON,
 * impide que otro sitio envíe peticiones con la sesión (CSRF).
 */
export function ponerCookieSesion(respuesta: FastifyReply, valor: string, expiraEn: Date, segura: boolean): void {
  const segundos = Math.max(0, Math.round((expiraEn.getTime() - Date.now()) / 1000));
  void respuesta.setCookie(NOMBRE_COOKIE_SESION, valor, {
    httpOnly: true,
    secure: segura,
    sameSite: "lax",
    path: "/",
    maxAge: segundos,
  });
}

export function borrarCookieSesion(respuesta: FastifyReply, segura: boolean): void {
  void respuesta.clearCookie(NOMBRE_COOKIE_SESION, { httpOnly: true, secure: segura, sameSite: "lax", path: "/" });
}
