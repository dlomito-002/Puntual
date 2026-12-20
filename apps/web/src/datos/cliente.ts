import { CODIGOS_ERROR, type CodigoError } from "@carrousel/esquemas";
import { z } from "zod";

export const RUTA_API = "/api";

/** Con mala cobertura una petición puede quedarse colgada. */
const ESPERA_MAXIMA_MS = 20_000;
const MENSAJE_SIN_CONEXION = "No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.";

const esquemaRespuesta = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), datos: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.object({ codigo: z.string(), mensaje: z.string() }) }),
]);

/** Fallo que se puede enseñar tal cual a la persona: `message` ya es legible (RNF-11). */
export class ErrorServidor extends Error {
  /** Código de la API, o SIN_CONEXION si no se llegó a ella. */
  readonly codigo: string;

  constructor(codigo: string, mensaje: string) {
    super(mensaje);
    this.name = "ErrorServidor";
    this.codigo = codigo;
  }
}

const errorInterno = (): ErrorServidor => new ErrorServidor("ERROR_INTERNO", CODIGOS_ERROR.ERROR_INTERNO);

export const esCodigoConocido = (codigo: string): codigo is CodigoError => Object.hasOwn(CODIGOS_ERROR, codigo);

async function leerCuerpo(respuesta: Response): Promise<z.infer<typeof esquemaRespuesta>> {
  let cuerpo: unknown;
  try {
    cuerpo = await respuesta.json();
  } catch {
    // Un proxy con la API caída contesta con HTML.
    throw new ErrorServidor("SIN_CONEXION", MENSAJE_SIN_CONEXION);
  }
  const resultado = esquemaRespuesta.safeParse(cuerpo);
  if (!resultado.success) {
    throw errorInterno();
  }
  return resultado.data;
}

/** Única puerta a la API: valida lo que llega y convierte cualquier fallo en ErrorServidor. */
export async function pedir<E extends z.ZodType>(
  esquema: E,
  metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  ruta: string,
  cuerpo?: object,
  esperaMaximaMs: number = ESPERA_MAXIMA_MS,
): Promise<z.infer<E>> {
  const respuesta = await fetch(`${RUTA_API}${ruta}`, {
    method: metodo,
    cache: "no-store",
    signal: AbortSignal.timeout(esperaMaximaMs),
    ...(cuerpo ? { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) } : {}),
  }).catch(() => {
    throw new ErrorServidor("SIN_CONEXION", MENSAJE_SIN_CONEXION);
  });
  const envoltorio = await leerCuerpo(respuesta);
  if (!envoltorio.ok) {
    throw new ErrorServidor(envoltorio.error.codigo, envoltorio.error.mensaje);
  }
  const datos = esquema.safeParse(envoltorio.datos);
  if (!datos.success) {
    throw errorInterno();
  }
  return datos.data;
}
