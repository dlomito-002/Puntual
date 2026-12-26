import { CODIGOS_ERROR, ENLACES, type Estado, esquemaEstado, ID_APP } from "@carrousel/esquemas";
import { URL_ACCESO_GOOGLE } from "./acceso.js";
import { ErrorServidor, pedir } from "./cliente.js";
import type { VueltaDeGoogle } from "./fragmento.js";
import { abrirEnNavegador } from "./nativo.js";

/**
 * Google no deja entrar en un WebView. La APK abre el navegador con el reto de un
 * verificador que se queda aquí (PKCE) y vuelve con un código que, sin él, no sirve.
 * En `localStorage` y no en `sessionStorage`: Android puede cerrar la app mientras
 * la persona está en Google.
 */
const CLAVE = "carrousel.google-verificador";
const BYTES_VERIFICADOR = 32;

const errorDeGoogle = (): ErrorServidor => new ErrorServidor("GOOGLE_FALLIDO", CODIGOS_ERROR.GOOGLE_FALLIDO);

const enBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export async function entrarConGoogleEnApk(): Promise<void> {
  try {
    const verificador = enBase64Url(crypto.getRandomValues(new Uint8Array(BYTES_VERIFICADOR)));
    const resumen = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificador));
    localStorage.setItem(CLAVE, verificador);
    await abrirEnNavegador(`${location.origin}${URL_ACCESO_GOOGLE}?destino=app&reto=${enBase64Url(new Uint8Array(resumen))}`);
  } catch {
    // Un teléfono sin navegador, por ejemplo: queda la contraseña.
    throw errorDeGoogle();
  }
}

/**
 * Sin un acceso empezado aquí no se canjea: con un enlace preparado, alguien podría
 * meter a la persona en una cuenta ajena. El verificador solo se gasta al entrar: si
 * no, un código inventado que llegara antes dejaría sin efecto el de verdad.
 */
export async function canjearCodigo(codigo: string): Promise<Estado> {
  const verificador = localStorage.getItem(CLAVE);
  if (verificador === null) {
    throw errorDeGoogle();
  }
  const estado = await pedir(esquemaEstado, "POST", "/auth/google/canje", { codigo, verificador });
  localStorage.removeItem(CLAVE);
  return estado;
}

/**
 * Enlace que abre la APK, y ninguna otra app, desde el navegador. `vuelta` ya viene
 * validada: un `;` permitiría cambiar a qué app se abre. Si la APK no está, sigue en la
 * web: sin decirlo, el navegador buscaría ese identificador en Google Play.
 */
export function enlaceALaApk(vuelta: VueltaDeGoogle): string {
  const fragmento = "codigo" in vuelta ? `codigo=${vuelta.codigo}` : `error=${vuelta.error}`;
  const esquema = location.protocol.replace(":", "");
  const reserva = encodeURIComponent(`${location.origin}/`);
  return `intent://${location.host}${ENLACES.volverDeGoogle}#${fragmento}#Intent;scheme=${esquema};package=${ID_APP};S.browser_fallback_url=${reserva};end`;
}
