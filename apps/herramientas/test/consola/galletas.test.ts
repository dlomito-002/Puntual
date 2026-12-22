import { describe, expect, it } from "vitest";
import { aplicarCookies, cabeceraCookie, GALLETAS_VACIAS, tieneSesion } from "../../src/consola/galletas.js";

const AHORA = Date.parse("2026-12-21T12:00:00Z");

describe("Cookies de cada identidad", () => {
  it("guarda las que pone la API y las devuelve en la cabecera Cookie, sin sus atributos", () => {
    const galletas = aplicarCookies(GALLETAS_VACIAS, ["carrousel_sesion=abc; Max-Age=3600; Path=/; HttpOnly; SameSite=Lax", "otra=1=2"], AHORA);
    expect(cabeceraCookie(galletas)).toBe("carrousel_sesion=abc; otra=1=2");
    expect(cabeceraCookie(GALLETAS_VACIAS)).toBeUndefined();
  });

  it("sustituye la que ya tenía y borra las que caducan, como un navegador", () => {
    const antes = aplicarCookies(GALLETAS_VACIAS, ["a=1", "b=2", "c=3", "d=4", "e=5"], AHORA);
    // La que caduca justo ahora ya no vale.
    const despues = aplicarCookies(
      antes,
      ["a=nuevo", "b=; Max-Age=0", "c=; Expires=Thu, 01 Jan 1970 00:00:00 GMT", "d=4; Expires=Mon, 21 Dec 2026 13:00:00 GMT", "e=5; Expires=Mon, 21 Dec 2026 12:00:00 GMT"],
      AHORA,
    );
    expect(cabeceraCookie(despues)).toBe("a=nuevo; d=4");
    // No cambia las que ya tenía: cada respuesta da otras.
    expect(cabeceraCookie(antes)).toBe("a=1; b=2; c=3; d=4; e=5");
  });

  it("ignora lo que no es una cookie", () => {
    expect(cabeceraCookie(aplicarCookies(GALLETAS_VACIAS, ["", "sin-igual", "=sin-nombre"], AHORA))).toBeUndefined();
  });

  it("sabe si queda la de la sesión, con el prefijo __Host- o sin él", () => {
    expect(tieneSesion(aplicarCookies(GALLETAS_VACIAS, ["carrousel_sesion=abc"], AHORA))).toBe(true);
    expect(tieneSesion(aplicarCookies(GALLETAS_VACIAS, ["__Host-carrousel_sesion=abc; Secure"], AHORA))).toBe(true);
    expect(tieneSesion(aplicarCookies(GALLETAS_VACIAS, ["carrousel_google=abc"], AHORA))).toBe(false);
    expect(tieneSesion(GALLETAS_VACIAS)).toBe(false);
  });
});
