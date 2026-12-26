import { isAbsolute, join } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";

export interface PlanDeCompilacion {
  firmada: boolean;
  /** Argumentos de Gradle. */
  gradle: readonly string[];
  /** Dentro de `app/build/outputs/apk`. */
  apk: string;
}

const DE_PRUEBAS: PlanDeCompilacion = { firmada: false, gradle: ["assembleDebug"], apk: "debug/app-debug.apk" };
const PARA_REPARTIR: PlanDeCompilacion = {
  firmada: true,
  // Gradle deja un proceso esperando la siguiente compilación, y se quedaría con la clave de la firma.
  gradle: ["--no-daemon", "assembleRelease"],
  apk: "release/app-release.apk",
};

/** La crea Android Studio en cada equipo, siempre con la misma contraseña. */
const ALIAS_DE_DEPURACION = "androiddebugkey";

/** Los lee `android/app/build.gradle`. */
const esquemaFirma = (existe: (ruta: string) => boolean) =>
  z.object({
    FIRMA_ALMACEN: z
      .string({ error: "falta el archivo con la clave de la firma" })
      .refine(isAbsolute, { error: "debe ser la ruta completa del archivo", abort: true })
      .refine(existe, "no existe ese archivo"),
    FIRMA_ALIAS: z
      .string({ error: "falta el nombre de la clave" })
      .min(1, "falta el nombre de la clave")
      .refine((alias) => alias.toLowerCase() !== ALIAS_DE_DEPURACION, "la clave de depuración no sirve para repartir la app"),
    FIRMA_CLAVE: z.string({ error: "falta la contraseña" }).min(1, "falta la contraseña"),
  });

/** Para lo que no firma: cuantos menos procesos vean la contraseña, mejor. */
export const sinFirma = (entorno: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(entorno).filter(([nombre]) => !nombre.startsWith("FIRMA_")));

/** Lo que pide quien compila, comprobado antes de empezar: Gradle tarda y sus errores se entienden peor. */
export function planDeCompilacion(
  argumentos: readonly string[],
  entorno: Record<string, string | undefined>,
  urlApp: string,
  existe: (ruta: string) => boolean,
): PlanDeCompilacion {
  const { values } = parseArgs({ args: [...argumentos], options: { firmada: { type: "boolean", default: false } } });
  if (!values.firmada) {
    return DE_PRUEBAS;
  }
  if (!urlApp.startsWith("https://")) {
    throw new Error("URL_APP: la APK para repartir solo abre direcciones https");
  }
  const firma = esquemaFirma(existe).safeParse(entorno);
  if (!firma.success) {
    throw new Error(firma.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("\n"));
  }
  return PARA_REPARTIR;
}

const HUELLA = /certificate SHA-256 digest: ([0-9a-f]{64})/;

/** La huella SHA-256 en lo que escribe `apksigner verify --print-certs`. */
export function huellaDe(salida: string): string {
  const huella = HUELLA.exec(salida)?.[1];
  if (!huella) {
    throw new Error("La APK no lleva una firma válida");
  }
  return huella;
}

/** El `.jar`, que se lanza igual en todos los sistemas. `versiones`: lo que hay en la carpeta `build-tools` del SDK. */
export function rutaApksigner(sdk: string, versiones: readonly string[]): string {
  const ultima = versiones
    .filter((nombre) => /^\d/.test(nombre))
    .toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .at(-1);
  if (!ultima) {
    throw new Error("El SDK de Android no tiene build-tools: no se puede comprobar la firma");
  }
  return join(sdk, "build-tools", ultima, "lib/apksigner.jar");
}
