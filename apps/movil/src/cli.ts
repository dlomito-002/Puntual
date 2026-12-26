import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { huellaDe, planDeCompilacion, rutaApksigner, sinFirma } from "./compilacion.js";
import { configuracionCapacitor, PAGINA_SIN_CONEXION } from "./configuracion.js";
import { entornoAndroid } from "./entorno-android.js";
import { conDireccion } from "./paginas.js";

const DIRECTORIO = join(import.meta.dirname, "..");
const DIRECTORIO_ANDROID = join(DIRECTORIO, "android");
/** Con Node y Java directamente: los scripts de siempre (`cap`, `gradlew`, `apksigner`) son otros en Windows, y Node no los lanza. */
const CAPACITOR = join(DIRECTORIO, "node_modules/@capacitor/cli/bin/capacitor");
const GRADLE = join(DIRECTORIO_ANDROID, "gradle/wrapper/gradle-wrapper.jar");
const DIRECTORIO_APK = join(DIRECTORIO_ANDROID, "app/build/outputs/apk");

type Salida = "inherit" | "pipe";

/** Devuelve lo que escribe si `salida` es «pipe»; si no, va a la pantalla. */
function lanzar(comando: string, argumentos: readonly string[], directorio: string, entorno: NodeJS.ProcessEnv, salida: Salida = "inherit"): string {
  const { status, error, stdout } = spawnSync(comando, argumentos, {
    cwd: directorio,
    env: entorno,
    stdio: ["inherit", salida, "inherit"],
    encoding: "utf8",
  });
  if (error) {
    throw error;
  }
  if (status !== 0) {
    throw new Error(`Falló: ${comando} ${argumentos.join(" ")}`);
  }
  return stdout ?? "";
}

/** Lo único que va dentro de la APK. Capacitor exige un index.html, aunque no se abre nunca. */
function escribirPaginas(urlApp: string): void {
  const leer = (nombre: string): string => readFileSync(join(DIRECTORIO, "paginas", nombre), "utf8");
  const destino = join(DIRECTORIO, "web");
  mkdirSync(destino, { recursive: true });
  writeFileSync(join(destino, "index.html"), leer("index.html"));
  writeFileSync(join(destino, PAGINA_SIN_CONEXION), conDireccion(leer(PAGINA_SIN_CONEXION), urlApp));
}

/** Compila la APK que abre la app publicada en URL_APP: la de pruebas o, con `--firmada`, la de repartir. */
function compilar(argumentos: readonly string[]): void {
  const { urlApp, configuracion } = configuracionCapacitor(process.env);
  const plan = planDeCompilacion(argumentos, process.env, urlApp, existsSync);
  const android = entornoAndroid(process.env, homedir(), existsSync, process.platform);
  const entorno = { ...process.env, ...android };
  const java = join(android.JAVA_HOME, "bin/java");
  writeFileSync(join(DIRECTORIO, "capacitor.config.json"), `${JSON.stringify(configuracion, null, 2)}\n`);
  escribirPaginas(urlApp);
  lanzar(process.execPath, [CAPACITOR, "sync", "android"], DIRECTORIO, sinFirma(entorno));
  lanzar(java, ["-Dorg.gradle.appname=gradlew", "-jar", GRADLE, "--quiet", ...plan.gradle], DIRECTORIO_ANDROID, entorno);

  const apk = join(DIRECTORIO_APK, plan.apk);
  if (!plan.firmada) {
    console.log(`\nAPK de pruebas para ${urlApp}:\n${apk}`);
    return;
  }
  const apksigner = rutaApksigner(android.ANDROID_HOME, readdirSync(join(android.ANDROID_HOME, "build-tools")));
  const huella = huellaDe(lanzar(java, ["-jar", apksigner, "verify", "--print-certs", apk], DIRECTORIO, sinFirma(entorno), "pipe"));
  console.log(`\nAPK firmada para ${urlApp}:\n${apk}\n\nLa web se compila con su huella:\nHUELLAS_APK=${huella}`);
}

try {
  compilar(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
