/** 32 bytes en base64url, como los emite la API. */
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

const valorDelFragmento = (fragmento: string, clave: string): string | null =>
  new URLSearchParams(fragmento.replace(/^#/, "")).get(clave);

/** Token de un enlace de correo (`#token=…`); null si falta o está cortado. */
export function tokenDelFragmento(fragmento: string): string | null {
  const token = valorDelFragmento(fragmento, "token");
  return token !== null && FORMATO_TOKEN.test(token) ? token : null;
}

/** Código con el que vuelve un acceso fallido con Google (`#error=…`). */
export const errorDelFragmento = (fragmento: string): string | null => valorDelFragmento(fragmento, "error");
