import { normalizarEmail } from "@carrousel/dominio";
import { CONTRASENA_MAXIMA, CONTRASENA_MINIMA } from "@carrousel/esquemas";
import { z } from "zod";
import { ErrorApi } from "../comun/error-api.js";

const NOMBRE_MAXIMO = 160;
/** Corte previo a la normalización, para no procesar textos enormes. */
const EMAIL_MAXIMO_BRUTO = 320;

export const email = z
  .string()
  .max(EMAIL_MAXIMO_BRUTO)
  .transform((valor, ctx) => {
    const resultado = normalizarEmail(valor);
    if (!resultado.ok) {
      ctx.addIssue({ code: "custom", message: resultado.motivo });
      return z.NEVER;
    }
    return resultado.email;
  });

export const contrasenaNueva = z.string().min(CONTRASENA_MINIMA).max(CONTRASENA_MAXIMA);
const contrasenaExistente = z.string().min(1).max(CONTRASENA_MAXIMA);

/** Texto recortado, no vacío y sin caracteres de control (Postgres rechaza el nulo con un error interno). */
export const textoDeUnaLinea = (maximo: number) => z.string().trim().min(1).max(maximo).regex(/^\P{Cc}*$/u);

/** Con zona o desfase: una hora sin ellos sería ambigua (RN-33). */
export const instante = z.iso.datetime({ offset: true }).transform((texto) => new Date(texto));

/** Texto recortado que admite saltos de línea, pero no el carácter nulo, que Postgres rechaza. */
export const textoLibre = (minimo: number, maximo: number) =>
  z.string().trim().min(minimo).max(maximo).refine((texto) => !texto.includes("\0"));

export const nombrePersona = textoDeUnaLinea(NOMBRE_MAXIMO);

export const esquemaRegistro = z.strictObject({
  email,
  contrasena: contrasenaNueva,
  nombre: nombrePersona,
});

export const esquemaLogin = z.strictObject({ email, contrasena: contrasenaExistente });

export const esquemaCambioContrasena = z.strictObject({ actual: contrasenaExistente, nueva: contrasenaNueva });

export const esquemaPedirRecuperacion = z.strictObject({ email });

/** Token del enlace: 32 bytes en base64url, sin relleno. */
export const tokenEnlace = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const esquemaTokenEnlace = z.strictObject({ token: tokenEnlace });

export const esquemaConfirmarRecuperacion = z.strictObject({ token: tokenEnlace, contrasena: contrasenaNueva });

/** RNF-07: valida en el borde; un cuerpo inválido es un 400 sin detalles internos. */
export function validar<T>(esquema: z.ZodType<T>, cuerpo: unknown): T {
  const resultado = esquema.safeParse(cuerpo);
  if (!resultado.success) {
    throw new ErrorApi(400, "SOLICITUD_INVALIDA");
  }
  return resultado.data;
}
