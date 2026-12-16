/**
 * Normalización del correo (C3, A1, A2): minúsculas, Unicode NFC y sin
 * caracteres de control ni de formato invisibles. El mismo correo escrito de
 * formas distintas debe identificar a la misma cuenta.
 */
export type ResultadoEmail =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly motivo: "caracteres_invalidos" | "formato_invalido" };

/** RFC 5321: longitud máxima práctica de una dirección. */
const LONGITUD_MAXIMA = 254;

/** Controles C0/C1 y DEL (Cc) y caracteres de formato invisibles (Cf). */
const CARACTERES_PROHIBIDOS = /[\p{Cc}\p{Cf}]/u;

/** local@dominio.tld, sin espacios ni arrobas extra; el dominio no empieza por punto. */
const FORMATO = /^[^\s@]+@[^\s@.][^\s@]*\.[^\s@.]+$/u;

export function normalizarEmail(valor: string): ResultadoEmail {
  const recortado = valor.replace(/^ +| +$/g, "");
  if (CARACTERES_PROHIBIDOS.test(recortado)) {
    return { ok: false, motivo: "caracteres_invalidos" };
  }

  const email = recortado.normalize("NFC").toLowerCase();
  if (email.length > LONGITUD_MAXIMA || !FORMATO.test(email)) {
    return { ok: false, motivo: "formato_invalido" };
  }
  return { ok: true, email };
}
