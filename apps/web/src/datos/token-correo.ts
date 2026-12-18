import { tokenDelFragmento } from "./fragmento.js";

const CLAVE = "carrousel.confirmar-correo";

/**
 * Token para confirmar el correo. Exige la sesión de la cuenta, así que puede
 * haber que iniciarla antes, incluso saliendo a Google: por eso sobrevive en la
 * pestaña. No basta por sí solo para entrar ni para confirmar nada.
 */
export function leerTokenCorreo(): string | null {
  try {
    return tokenDelFragmento(`#token=${sessionStorage.getItem(CLAVE) ?? ""}`);
  } catch {
    return null;
  }
}

export function guardarTokenCorreo(token: string | null): void {
  try {
    if (token === null) {
      sessionStorage.removeItem(CLAVE);
    } else {
      sessionStorage.setItem(CLAVE, token);
    }
  } catch {
    // Sin almacenamiento solo se pierde al salir a Google; el enlace del correo sigue valiendo.
  }
}
