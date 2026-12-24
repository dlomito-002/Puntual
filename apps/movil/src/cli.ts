import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { configuracionCapacitor, PAGINA_SIN_CONEXION } from "./configuracion.js";
import { entornoAndroid } from "./entorno-android.js";
import { conDireccion } from "./paginas.js";

const DIRECTORIO = join(import.meta.dirname, "..");
const DIRECTORIO_ANDROID = join(DIRECTORIO, "android");
const APK = join(DIRECTORIO_ANDROID, "app/build/outputs/apk/debug/app-debug.apk");

function lanzar(comando: string, argumentos: readonly string[], directorio: string, entorno: NodeJS.ProcessEnv): void {
  const { status, error } = spawnSync(comando, argumentos, { cwd: directorio, env: entorno, stdio: "inherit" });
  if (error) {
    throw error;
  }
  if (status !== 0) {
    throw new Error(`Falló: ${comando} ${argumentos.join(" ")}`);
  }
}

/** Lo único que va dentro de la APK. Capacitor exige un index.html, aunque no se abre nunca. */
function escribirPaginas(urlApp: string): void {
  const leer = (nombre: string): string => readFileSync(join(DIRECTORIO, "paginas", nombre), "utf8");
  const destino = join(DIRECTORIO, "web");
  mkdirSync(destino, { recursive: true });
  writeFileSync(join(destino, "index.html"), leer("index.html"));
  writeFileSync(join(destino, PAGINA_SIN_CONEXION), conDireccion(leer(PAGINA_SIN_CONEXION), urlApp));
}

/** Compila la APK de pruebas que abre la app publicada en URL_APP. */
function compilar(): void {
  const { urlApp, configuracion } = configuracionCapacitor(process.env);
  const entorno = { ...process.env, ...entornoAndroid(process.env, homedir(), existsSync) };
  writeFileSync(join(DIRECTORIO, "capacitor.config.json"), `${JSON.stringify(configuracion, null, 2)}\n`);
  escribirPaginas(urlApp);
  lanzar("pnpm", ["exec", "cap", "sync", "android"], DIRECTORIO, entorno);
  lanzar("./gradlew", ["--quiet", "assembleDebug"], DIRECTORIO_ANDROID, entorno);
  console.log(`\nAPK de pruebas para ${urlApp}:\n${APK}`);
}

try {
  compilar();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
