/** 32 bytes en base64url, como los emite la API. */
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** Lo que se escribe en otra dirección tiene que tener esta forma. */
const FORMATO_MOTIVO = /^[A-Z_]{1,40}$/;

const valorDelFragmento = (fragmento: string, clave: string): string | null =>
  new URLSearchParams(fragmento.replace(/^#/, "")).get(clave);

function secretoDelFragmento(fragmento: string, clave: string): string | null {
  const valor = valorDelFragmento(fragmento, clave);
  return valor !== null && FORMATO_TOKEN.test(valor) ? valor : null;
}

/** Token de un enlace de correo (`#token=…`); null si falta o está cortado. */
export const tokenDelFragmento = (fragmento: string): string | null => secretoDelFragmento(fragmento, "token");

/** Código con el que vuelve un acceso fallido con Google (`#error=…`). */
export const errorDelFragmento = (fragmento: string): string | null => valorDelFragmento(fragmento, "error");

/** Con lo que vuelve Google a la APK: un código que canjear o el motivo del fallo. */
export type VueltaDeGoogle = { codigo: string } | { error: string };

/** Sin nada reconocible cuenta como un fallo: el fragmento lo puede escribir cualquiera. */
export function vueltaDeGoogle(fragmento: string): VueltaDeGoogle {
  const codigo = secretoDelFragmento(fragmento, "codigo");
  if (codigo !== null) {
    return { codigo };
  }
  const error = errorDelFragmento(fragmento);
  return { error: error !== null && FORMATO_MOTIVO.test(error) ? error : "GOOGLE_FALLIDO" };
}
