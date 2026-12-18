import type { FastifyReply, FastifyRequest } from "fastify";
import { nombreCookie } from "../comun/nombre-cookie.js";

export const nombreCookieSesion = (segura: boolean): string => nombreCookie("carrousel_sesion", segura);

export function leerCookieSesion(peticion: FastifyRequest, segura: boolean): string | undefined {
  return peticion.cookies[nombreCookieSesion(segura)];
}

/**
 * Cookie de sesión: HttpOnly (el JavaScript de la página no la lee), Secure
 * fuera de desarrollo y SameSite=Lax. Junto con aceptar solo cuerpos JSON,
 * impide que otro sitio envíe peticiones con la sesión (CSRF).
 */
export function ponerCookieSesion(respuesta: FastifyReply, valor: string, expiraEn: Date, segura: boolean): void {
  const segundos = Math.max(0, Math.round((expiraEn.getTime() - Date.now()) / 1000));
  void respuesta.setCookie(nombreCookieSesion(segura), valor, {
    httpOnly: true,
    secure: segura,
    sameSite: "lax",
    path: "/",
    maxAge: segundos,
  });
}

export function borrarCookieSesion(respuesta: FastifyReply, segura: boolean): void {
  void respuesta.clearCookie(nombreCookieSesion(segura), { httpOnly: true, secure: segura, sameSite: "lax", path: "/" });
}
