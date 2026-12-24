import { expect } from "@playwright/test";
import { z } from "zod";
import { entorno } from "../arnes/entorno.js";

const ESPERA_RESPUESTA_MS = 5_000;

const esquemaBusqueda = z.object({ messages: z.array(z.object({ ID: z.string() })) });
const esquemaMensaje = z.object({ Text: z.string() });

/**
 * El enlace a `ruta` del correo más reciente que recibió `email` en Mailpit. Espera a que llegue:
 * la API envía los correos en segundo plano.
 */
export async function enlaceDelCorreo(email: string, ruta: string): Promise<string> {
  const mensaje = `No llegó a ${email} un correo con un enlace a ${ruta}`;
  let enlace = "";
  let ultimoFallo = "";
  try {
    await expect
      .poll(
        async () => {
          // Si la función lanza, expect.poll no reintenta: un fallo pasajero de Mailpit cuenta como «aún no».
          try {
            enlace = await buscarEnlace(email, ruta);
            ultimoFallo = "";
          } catch (error) {
            ultimoFallo = error instanceof Error ? error.message : String(error);
          }
          return enlace;
        },
        { message: mensaje },
      )
      .not.toBe("");
  } catch (error) {
    throw ultimoFallo ? new Error(`${mensaje}. Mailpit: ${ultimoFallo}`, { cause: error }) : error;
  }
  return enlace;
}

async function buscarEnlace(email: string, ruta: string): Promise<string> {
  const { urlCorreo } = entorno();
  const busqueda = await pedir(`${urlCorreo}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, esquemaBusqueda);
  const id = busqueda.messages[0]?.ID;
  if (!id) {
    return "";
  }
  const { Text } = await pedir(`${urlCorreo}/api/v1/message/${encodeURIComponent(id)}`, esquemaMensaje);
  return enlaceA(Text, ruta);
}

async function pedir<T>(url: string, esquema: z.ZodType<T>): Promise<T> {
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(ESPERA_RESPUESTA_MS) });
  if (!respuesta.ok) {
    throw new Error(`${url} respondió ${respuesta.status}`);
  }
  return esquema.parse(await respuesta.json());
}

/** El primer enlace del texto que es de la app, va a `ruta` y lleva un token en el fragmento. */
function enlaceA(texto: string, ruta: string): string {
  const { origin } = new URL(entorno().urlWeb);
  for (const candidato of texto.match(/https?:\/\/\S+/g) ?? []) {
    const url = URL.parse(candidato);
    if (url?.origin === origin && url.pathname === ruta && url.hash.startsWith("#token=")) {
      return url.href;
    }
  }
  return "";
}
