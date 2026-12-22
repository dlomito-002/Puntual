import { pathToFileURL } from "node:url";
import pg from "pg";

/** Lo que los comandos leen del entorno. `INIT_CWD` es la carpeta desde la que se lanzó pnpm. */
export interface Entorno {
  readonly DATABASE_URL?: string | undefined;
  readonly INIT_CWD?: string | undefined;
}
export type Escribir = (linea: string) => void;
/** Un comando recibe lo que necesita y devuelve el código de salida: así se prueba sin lanzar procesos. */
export type Comando = (argumentos: readonly string[], entorno: Entorno, escribir: Escribir) => Promise<number>;

export const SALIDA_BIEN = 0;
export const SALIDA_FALLO = 1;
export const SALIDA_USO = 2;

export const DIRECCION_INVALIDA = "DATABASE_URL no es una dirección válida (postgres://usuario:clave@servidor:puerto/base).";

/** pnpm pasa el «--» que separa sus opciones de las del comando. */
export const sinSeparador = (argumentos: readonly string[]): string[] => (argumentos[0] === "--" ? argumentos.slice(1) : [...argumentos]);

/** A dónde se conecta, sin la contraseña, para que el operador vea que es el entorno que quería. */
export function destino(direccion: string): string | null {
  try {
    const url = new URL(direccion);
    return `${url.hostname}:${url.port || "5432"}${url.pathname} como ${decodeURIComponent(url.username)}`;
  } catch {
    return null;
  }
}

export const mensaje = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Null, y ya explicado, si no se puede. Quien la recibe la cierra. */
export async function conectar(direccion: string, escribir: Escribir): Promise<pg.Client | null> {
  const cliente = new pg.Client({ connectionString: direccion });
  // Si se corta a medias falla la consulta en curso, que es la que se cuenta. Sin esto, además caería el proceso.
  cliente.on("error", () => undefined);
  try {
    await cliente.connect();
    return cliente;
  } catch (error) {
    escribir(`No se pudo conectar a la base de datos: ${mensaje(error)}`);
    return null;
  }
}

/** Lanza el comando si el archivo es el que se ejecuta, no si lo importa una prueba. */
export async function lanzarSiEsElPrincipal(direccionDelModulo: string, comando: Comando): Promise<void> {
  if (process.argv[1] !== undefined && direccionDelModulo === pathToFileURL(process.argv[1]).href) {
    process.exitCode = await comando(process.argv.slice(2), process.env, (linea) => process.stdout.write(`${linea}\n`));
  }
}
