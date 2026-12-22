import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createWriteStream, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as esperar } from "node:timers/promises";

const ESPERA_ARRANQUE_MS = 90_000;
const PAUSA_SONDEO_MS = 250;
const ESPERA_RESPUESTA_MS = 1_000;
const ESPERA_CIERRE_MS = 5_000;
/** Lo último que escribió un proceso, para explicar por qué no arrancó. */
const LINEAS_REGISTRO = 40;

export interface Proceso {
  readonly nombre: string;
  detener: () => Promise<void>;
}

/** Un puerto libre al azar: así nunca choca con lo que haya en marcha en la máquina. */
export async function puertoLibre(): Promise<number> {
  const servidor = createServer();
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const direccion = servidor.address();
  servidor.close();
  await once(servidor, "close");
  if (direccion === null || typeof direccion === "string") {
    throw new Error("No se pudo reservar un puerto libre");
  }
  return direccion.port;
}

interface Lanzamiento {
  nombre: string;
  argumentos: readonly string[];
  directorio: string;
  entorno: Readonly<Record<string, string>>;
  /** Responde 200 cuando el proceso está listo. */
  urlListo: string;
  /** Donde se guarda todo lo que escribe, para ver qué pasó si una prueba falla. */
  archivoRegistro: string;
}

/** Lanza un proceso de Node y espera a que responda. Si no llega a hacerlo, lo para y explica por qué. */
export async function lanzar(lanzamiento: Lanzamiento): Promise<Proceso> {
  const { nombre, argumentos, directorio, entorno, urlListo, archivoRegistro } = lanzamiento;
  const hijo = spawn(process.execPath, argumentos, { cwd: directorio, env: entorno, stdio: ["ignore", "pipe", "pipe"] });
  // Sin escucharlo, un fallo al lanzarlo (ENOENT, EACCES) tumbaría a Playwright.
  let fallo: Error | null = null;
  hijo.once("error", (error) => {
    fallo = error;
  });
  const { ultimas, cerrado } = registrar(hijo, archivoRegistro);

  // Si Playwright termina sin llegar a pararlo (un fallo inesperado), que no quede suelto.
  const matar = (): void => void hijo.kill("SIGKILL");
  process.once("exit", matar);
  const detener = async (): Promise<void> => {
    process.off("exit", matar);
    await pararYEsperar(hijo, cerrado);
  };

  try {
    await esperarListo(hijo, urlListo, () => fallo);
    return { nombre, detener };
  } catch (error) {
    await detener();
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(`${nombre} no arrancó: ${motivo}\n${ultimas().join("\n")}`, { cause: error });
  }
}

interface Registro {
  ultimas: () => readonly string[];
  /** El proceso terminó y todo lo que escribió está en el archivo: `exit` puede llegar antes que sus últimas líneas. */
  cerrado: Promise<void>;
}

/** Guarda la salida en el archivo y recuerda las últimas líneas. */
function registrar(hijo: ChildProcess, archivoRegistro: string): Registro {
  mkdirSync(dirname(archivoRegistro), { recursive: true });
  const archivo = createWriteStream(archivoRegistro);
  archivo.on("error", (error) => console.error(`No se pudo escribir ${archivoRegistro}:`, error));
  let lineas: readonly string[] = [];
  for (const flujo of [hijo.stdout, hijo.stderr]) {
    if (flujo) {
      // Los dos escriben en el mismo archivo: lo cierra quien sabe que han terminado los dos.
      flujo.pipe(archivo, { end: false });
      createInterface({ input: flujo }).on("line", (linea) => {
        lineas = [...lineas, linea].slice(-LINEAS_REGISTRO);
      });
    }
  }
  // `close` llega también tras un error de escritura, cuando `finish` ya no llegaría.
  const cerrarArchivo = (): Promise<void> =>
    new Promise((resolver) => {
      if (archivo.closed) {
        resolver();
        return;
      }
      archivo.once("close", () => resolver());
      archivo.end();
    });
  // Con `once` de node:events, un evento `error` la rechazaría: aquí solo importa que se cierren.
  const cerrado = new Promise<void>((resolver) => hijo.once("close", () => resolver())).then(cerrarArchivo);
  return { ultimas: () => lineas, cerrado };
}

async function esperarListo(hijo: ChildProcess, url: string, fallo: () => Error | null): Promise<void> {
  const limite = Date.now() + ESPERA_ARRANQUE_MS;
  while (Date.now() < limite) {
    const error = fallo();
    if (error) {
      throw error;
    }
    if (hijo.exitCode !== null || hijo.signalCode !== null) {
      throw new Error(`terminó con ${hijo.exitCode ?? hijo.signalCode}`);
    }
    try {
      const respuesta = await fetch(url, { signal: AbortSignal.timeout(ESPERA_RESPUESTA_MS) });
      await respuesta.body?.cancel();
      if (respuesta.ok) {
        return;
      }
    } catch {
      // Todavía no escucha: se vuelve a probar.
    }
    await esperar(PAUSA_SONDEO_MS);
  }
  throw new Error(`no respondió en ${url} en ${ESPERA_ARRANQUE_MS / 1000} s`);
}

async function pararYEsperar(hijo: ChildProcess, cerrado: Promise<void>): Promise<void> {
  if (hijo.pid === undefined) {
    // No llegó a lanzarse: no hay nada que parar.
    return;
  }
  hijo.kill("SIGTERM");
  const plazo = new AbortController();
  const aTiempo = await Promise.race([
    cerrado.then(() => true),
    esperar(ESPERA_CIERRE_MS, false, { signal: plazo.signal }).catch(() => false),
  ]);
  plazo.abort();
  if (!aTiempo) {
    hijo.kill("SIGKILL");
    await cerrado;
  }
}
