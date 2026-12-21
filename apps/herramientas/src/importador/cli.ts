import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import pg from "pg";
import { leerCsvCentros } from "./csv.js";
import { importarCentros } from "./importar.js";
import { informe } from "./informe.js";

/** Lo que el comando lee del entorno. `INIT_CWD` es la carpeta desde la que se lanzó pnpm. */
export interface Entorno {
  readonly DATABASE_URL?: string | undefined;
  readonly INIT_CWD?: string | undefined;
}

type Escribir = (linea: string) => void;

const SALIDA_BIEN = 0;
const SALIDA_FALLO = 1;
const SALIDA_USO = 2;

const USO = [
  "Uso: pnpm importar-centros --empresa <código> --archivo <centros.csv> [--aplicar]",
  "",
  "Carga en la empresa los centros de costo del CSV (UTF-8, separado por comas, cabecera codigo,nombre,padre).",
  "Crea los nuevos, renombra y mueve los que ya existen y deja como están los que no vienen.",
  "Sin --aplicar solo simula: lo ensaya entero y no guarda nada.",
  "DATABASE_URL: la del usuario de las migraciones, que salta el RLS.",
];

type Opciones = { readonly empresa: string; readonly archivo: string; readonly aplicar: boolean } | { readonly ayuda: true } | null;

function leerOpciones(argumentos: readonly string[]): Opciones {
  try {
    const { values } = parseArgs({
      // pnpm pasa el «--» que separa sus opciones de las del comando.
      args: argumentos[0] === "--" ? argumentos.slice(1) : [...argumentos],
      options: { empresa: { type: "string" }, archivo: { type: "string" }, aplicar: { type: "boolean" }, ayuda: { type: "boolean", short: "h" } },
    });
    if (values.ayuda) {
      return { ayuda: true };
    }
    return values.empresa && values.archivo ? { empresa: values.empresa, archivo: values.archivo, aplicar: values.aplicar ?? false } : null;
  } catch {
    return null;
  }
}

/** A dónde se conecta, sin la contraseña, para que el operador vea que es el entorno que quería. */
function destino(direccion: string): string | null {
  try {
    const url = new URL(direccion);
    return `${url.hostname}:${url.port || "5432"}${url.pathname} como ${decodeURIComponent(url.username)}`;
  } catch {
    return null;
  }
}

const mensaje = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function importar(direccion: string, empresa: string, filas: Parameters<typeof importarCentros>[2], aplicar: boolean, escribir: Escribir): Promise<number> {
  const cliente = new pg.Client({ connectionString: direccion });
  try {
    await cliente.connect();
  } catch (error) {
    escribir(`No se pudo conectar a la base de datos: ${mensaje(error)}`);
    return SALIDA_FALLO;
  }
  try {
    const resultado = await importarCentros(cliente, empresa, filas, { aplicar });
    if (!resultado.ok) {
      escribir(["No se ha cambiado nada:", ...resultado.errores.map((error) => `  ${error}`)].join("\n"));
      return SALIDA_FALLO;
    }
    informe(resultado).forEach(escribir);
    return SALIDA_BIEN;
  } catch (error) {
    // Pudo cortarse al guardar: la carga es idempotente, así que una simulación dice cómo quedó.
    escribir(`No se pudo terminar la carga: ${mensaje(error)}. Lánzala otra vez sin --aplicar para ver cómo quedó.`);
    return SALIDA_FALLO;
  } finally {
    await cliente.end();
  }
}

/** El comando `importar-centros`. Devuelve el código de salida. */
export async function ejecutar(argumentos: readonly string[], entorno: Entorno, escribir: Escribir): Promise<number> {
  const opciones = leerOpciones(argumentos);
  if (opciones === null || "ayuda" in opciones) {
    USO.forEach(escribir);
    return opciones === null ? SALIDA_USO : SALIDA_BIEN;
  }
  if (!entorno.DATABASE_URL) {
    escribir("Falta DATABASE_URL: la del usuario de las migraciones, que salta el RLS.");
    return SALIDA_USO;
  }
  const base = destino(entorno.DATABASE_URL);
  if (base === null) {
    escribir("DATABASE_URL no es una dirección válida (postgres://usuario:clave@servidor:puerto/base).");
    return SALIDA_USO;
  }
  const ruta = resolve(entorno.INIT_CWD ?? process.cwd(), opciones.archivo);
  let texto: string;
  try {
    texto = await readFile(ruta, "utf8");
  } catch (error) {
    escribir(`No se pudo leer el archivo ${ruta}: ${mensaje(error)}`);
    return SALIDA_FALLO;
  }
  const lectura = leerCsvCentros(texto);
  if (!lectura.ok) {
    escribir(["El archivo tiene errores; no se ha cambiado nada:", ...lectura.errores.map((error) => `  ${error}`)].join("\n"));
    return SALIDA_FALLO;
  }
  escribir(`Base de datos: ${base}`);
  return importar(entorno.DATABASE_URL, opciones.empresa, lectura.filas, opciones.aplicar, escribir);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await ejecutar(process.argv.slice(2), process.env, (linea) => process.stdout.write(`${linea}\n`));
}
