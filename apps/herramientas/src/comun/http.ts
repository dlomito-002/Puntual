import { z } from "zod";
import { mensaje } from "./terminal.js";

/** Como las da `URL`: el IPv6 va entre corchetes. */
const LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** El origen, si la dirección no lleva nada más. */
export function leerOrigen(direccion: string): string | null {
  const url = URL.canParse(direccion) ? new URL(direccion) : null;
  return url && /^https?:$/.test(url.protocol) && url.href === `${url.origin}/` ? url.origin : null;
}

export const esLocal = (origen: string): boolean => LOCALES.has(new URL(origen).hostname);

/** Sin TLS solo en la propia máquina: fuera, la sesión y la contraseña viajarían a la vista. */
export const sinCifrarFueraDeLocal = (origen: string): boolean => new URL(origen).protocol !== "https:" && !esLocal(origen);

/** `fetch` solo dice «fetch failed»: el motivo va en la causa, que a veces solo trae un código. */
export function motivo(error: unknown): string {
  const causa: unknown = error instanceof Error && error.cause !== undefined ? error.cause : error;
  return mensaje(causa) || (causa as { code?: string }).code || mensaje(error);
}

/** Lo que contesta `GET /salud` de la API cuando está en marcha. */
export const esquemaSalud = z.object({ ok: z.literal(true), datos: z.object({ estado: z.literal("ok") }) });

export function leerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}
