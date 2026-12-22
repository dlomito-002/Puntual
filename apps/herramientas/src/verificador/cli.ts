import { parseArgs } from "node:util";
import { CATALOGO_ESPERADO, leerCatalogo, VARIANTES_RESTAURADAS } from "@carrousel/db/catalogo";
import type pg from "pg";
import {
  conectar,
  destino,
  DIRECCION_INVALIDA,
  type Entorno,
  type Escribir,
  lanzarSiEsElPrincipal,
  mensaje,
  SALIDA_BIEN,
  SALIDA_FALLO,
  SALIDA_USO,
  sinSeparador,
} from "../comun/terminal.js";
import { compararCatalogos } from "./comparar.js";
import { revisarUsuario } from "./usuario.js";
import { revisarWeb } from "./web.js";

const USO = [
  "Uso: pnpm verificar-entorno [--url <https://dirección-de-la-app>]",
  "",
  "Comprueba que la base de datos tiene el esquema, los permisos y las funciones que dejan las migraciones",
  "de esta versión, y que la API se conecta sin permisos de más. No cambia nada ni mira los datos.",
  "Con --url revisa también la app publicada desde fuera: la web, la API detrás de /api y las cabeceras.",
  "DATABASE_URL: la misma con la que se conecta la API.",
];
const CONSEJO = [
  "El esquema solo cambia con migraciones (RNF-12). Si falta algo, aplica las pendientes con pnpm db:migrate;",
  "si sobra o no coincide, la base de datos es de otra versión o se cambió a mano.",
];

type Opciones = { readonly ayuda: true } | { readonly origen: string | null } | { readonly error: readonly string[] };

/** El origen, si la dirección no lleva nada más. */
function leerOrigen(direccion: string): string | null {
  const url = URL.canParse(direccion) ? new URL(direccion) : null;
  return url && /^https?:$/.test(url.protocol) && url.href === `${url.origin}/` ? url.origin : null;
}

function leerOpciones(argumentos: readonly string[]): Opciones {
  try {
    const { values } = parseArgs({ args: sinSeparador(argumentos), options: { url: { type: "string" }, ayuda: { type: "boolean", short: "h" } } });
    if (values.ayuda) {
      return { ayuda: true };
    }
    const origen = values.url === undefined ? null : leerOrigen(values.url);
    return values.url !== undefined && origen === null ? { error: ["--url es la dirección de la app, sin ruta: https://app.ejemplo.com"] } : { origen };
  } catch {
    return { error: USO };
  }
}

/** Escribe el resultado de un apartado y devuelve cuántos problemas tiene. */
function contar(titulo: string, problemas: readonly string[], escribir: Escribir, consejo: readonly string[] = []): number {
  escribir(`${problemas.length === 0 ? "✓" : "✗"} ${titulo}`);
  [...problemas, ...(problemas.length === 0 ? [] : consejo)].forEach((linea) => escribir(`    ${linea}`));
  return problemas.length;
}

async function verificar(cliente: pg.Client, origen: string | null, escribir: Escribir): Promise<number> {
  const deUsuario = contar("Usuario de la API", await revisarUsuario(cliente), escribir);
  const diferencias = compararCatalogos(CATALOGO_ESPERADO, await leerCatalogo(cliente), VARIANTES_RESTAURADAS);
  const deEsquema = contar("Esquema, permisos y funciones", diferencias, escribir, CONSEJO);
  if (origen === null) {
    escribir("– App publicada: sin revisar (usa --url)");
    return deUsuario + deEsquema;
  }
  return deUsuario + deEsquema + contar(`App publicada en ${origen}`, await revisarWeb(origen), escribir);
}

/** El comando `verificar-entorno`. Devuelve el código de salida. */
export async function ejecutar(argumentos: readonly string[], entorno: Entorno, escribir: Escribir): Promise<number> {
  const opciones = leerOpciones(argumentos);
  if ("ayuda" in opciones) {
    USO.forEach(escribir);
    return SALIDA_BIEN;
  }
  if ("error" in opciones) {
    opciones.error.forEach(escribir);
    return SALIDA_USO;
  }
  if (!entorno.DATABASE_URL) {
    escribir("Falta DATABASE_URL: la misma con la que se conecta la API.");
    return SALIDA_USO;
  }
  const base = destino(entorno.DATABASE_URL);
  if (base === null) {
    escribir(DIRECCION_INVALIDA);
    return SALIDA_USO;
  }
  escribir(`Base de datos: ${base}`);
  const cliente = await conectar(entorno.DATABASE_URL, escribir);
  if (!cliente) {
    return SALIDA_FALLO;
  }
  try {
    const problemas = await verificar(cliente, opciones.origen, escribir);
    escribir(problemas === 0 ? "Todo está como se espera." : `Hay ${problemas} problema${problemas === 1 ? "" : "s"}.`);
    return problemas === 0 ? SALIDA_BIEN : SALIDA_FALLO;
  } catch (error) {
    escribir(`No se pudo terminar la comprobación: ${mensaje(error)}`);
    return SALIDA_FALLO;
  } finally {
    await cliente.end();
  }
}

await lanzarSiEsElPrincipal(import.meta.url, ejecutar);
