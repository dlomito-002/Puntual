import type { CodigoError } from "./error-api.js";

/** Envoltorio común de todas las respuestas de la API. */
export type Respuesta<T> = { ok: true; datos: T } | { ok: false; error: { codigo: CodigoError; mensaje: string } };

export const exito = <T>(datos: T): Respuesta<T> => ({ ok: true, datos });

export const fallo = (codigo: CodigoError, mensaje: string): Respuesta<never> => ({
  ok: false,
  error: { codigo, mensaje },
});
