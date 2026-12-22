import { cabeceraCookie, type Galletas } from "./galletas.js";
import type { Metodo } from "./ordenes.js";

/** Como en producción y con `pnpm dev`: la API vive bajo /api en el origen de la app. */
export const PREFIJO_API = "/api";
/** Un reporte grande tarda; más que esto ya es que no contesta. */
const ESPERA_MAXIMA_MS = 30_000;
/** Mucho más que el mayor reporte. Un servidor que envía más no es la API, y llenaría la memoria. */
export const MAXIMO_RESPUESTA = 5 * 1024 * 1024;
const RUTA_DE_LOGIN = `${PREFIJO_API}/auth/login`;

export interface Contestacion {
  readonly estado: number;
  readonly textoEstado: string;
  /** El canal de avisos (SSE) no termina nunca: no se lee. */
  readonly esCanal: boolean;
  readonly texto: string;
  /** Pasaba de `MAXIMO_RESPUESTA`: `texto` es solo el principio. */
  readonly truncada: boolean;
  readonly ubicacion: string | null;
  readonly cookies: readonly string[];
}

export interface OpcionesEnvio {
  /** Control+C: corta la petición sin esperar a que conteste. */
  readonly interrupcion?: AbortSignal;
  readonly esperaMs?: number;
}

/**
 * La dirección de una ruta de la API, si no se sale de ella: `..` y `%2e%2e` suben un nivel al resolverse.
 * El servidor no puede cambiar: tras el origen va siempre `/api`, que empieza la ruta.
 */
export function direccionDe(origen: string, ruta: string): URL | null {
  const texto = `${origen}${PREFIJO_API}${ruta}`;
  const url = URL.canParse(texto) ? new URL(texto) : null;
  return url?.pathname.startsWith(`${PREFIJO_API}/`) ? url : null;
}

/** Si es el inicio de sesión, se escriba como se escriba (`/%61uth/login`, `/auth//login/`…). */
export function esInicioDeSesion(direccion: URL): boolean {
  let camino = direccion.pathname;
  try {
    camino = decodeURIComponent(camino);
  } catch {
    // Un `%` suelto: se compara tal cual.
  }
  return camino.toLowerCase().replaceAll(/\/+/g, "/").replace(/\/$/, "") === RUTA_DE_LOGIN;
}

async function leerCuerpo(cuerpo: ReadableStream<Uint8Array> | null): Promise<{ readonly texto: string; readonly truncada: boolean }> {
  if (cuerpo === null) {
    return { texto: "", truncada: false };
  }
  const trozos: Uint8Array[] = [];
  let leidos = 0;
  for await (const trozo of cuerpo) {
    trozos.push(trozo.subarray(0, MAXIMO_RESPUESTA - leidos));
    leidos += trozo.length;
    if (leidos > MAXIMO_RESPUESTA) {
      // Salir del bucle cancela el resto.
      break;
    }
  }
  return { texto: Buffer.concat(trozos).toString("utf8"), truncada: leidos > MAXIMO_RESPUESTA };
}

/**
 * Sin cabecera Origin, como un servidor o la app nativa: la API solo la contrasta si viene (CSRF).
 * Las redirecciones no se siguen: llevarían la cookie a otra dirección.
 */
export async function enviar(
  direccion: URL,
  metodo: Metodo,
  cuerpo: unknown,
  galletas: Galletas,
  { interrupcion, esperaMs = ESPERA_MAXIMA_MS }: OpcionesEnvio = {},
): Promise<Contestacion> {
  const cookie = cabeceraCookie(galletas);
  const plazo = AbortSignal.timeout(esperaMs);
  const respuesta = await fetch(direccion, {
    method: metodo,
    redirect: "manual",
    signal: interrupcion === undefined ? plazo : AbortSignal.any([plazo, interrupcion]),
    headers: {
      accept: "application/json",
      ...(cuerpo === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie === undefined ? {} : { cookie }),
    },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  });
  const esCanal = (respuesta.headers.get("content-type") ?? "").startsWith("text/event-stream");
  if (esCanal) {
    await respuesta.body?.cancel();
  }
  const { texto, truncada } = esCanal ? { texto: "", truncada: false } : await leerCuerpo(respuesta.body);
  return {
    estado: respuesta.status,
    textoEstado: respuesta.statusText,
    esCanal,
    texto,
    truncada,
    ubicacion: respuesta.headers.get("location"),
    cookies: respuesta.headers.getSetCookie(),
  };
}
