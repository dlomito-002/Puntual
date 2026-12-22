import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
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
import { leerCsvCentros } from "./csv.js";
import { importarCentros } from "./importar.js";
import { informe } from "./informe.js";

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
      args: sinSeparador(argumentos),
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

async function importar(direccion: string, empresa: string, filas: Parameters<typeof importarCentros>[2], aplicar: boolean, escribir: Escribir): Promise<number> {
  const cliente = await conectar(direccion, escribir);
  if (!cliente) {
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
    escribir(DIRECCION_INVALIDA);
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

await lanzarSiEsElPrincipal(import.meta.url, ejecutar);
