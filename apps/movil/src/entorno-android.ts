import { join } from "node:path";

export interface EntornoAndroid {
  JAVA_HOME: string;
  ANDROID_HOME: string;
}

interface CarpetasDeStudio {
  java: string;
  /** Dentro de la carpeta personal. */
  sdk: string;
}

const EN_MAC: CarpetasDeStudio = { java: "/Applications/Android Studio.app/Contents/jbr/Contents/Home", sdk: "Library/Android/sdk" };
const EN_WINDOWS: CarpetasDeStudio = { java: "C:\\Program Files\\Android\\Android Studio\\jbr", sdk: "AppData/Local/Android/Sdk" };

/** Dónde están el JDK y el SDK: lo que diga el entorno o, si no dice nada, lo que instala Android Studio en un Mac o en Windows. */
export function entornoAndroid(
  entorno: Record<string, string | undefined>,
  carpetaPersonal: string,
  existe: (ruta: string) => boolean,
  sistema: NodeJS.Platform,
): EntornoAndroid {
  const deStudio = sistema === "win32" ? EN_WINDOWS : EN_MAC;
  const buscar = (variable: keyof EntornoAndroid, porDefecto: string, que: string): string => {
    const ruta = entorno[variable] || porDefecto;
    if (!existe(ruta)) {
      throw new Error(`No se encuentra ${que}. Indica su carpeta en ${variable}.`);
    }
    return ruta;
  };
  return {
    JAVA_HOME: buscar("JAVA_HOME", deStudio.java, "el JDK (21 o posterior)"),
    ANDROID_HOME: buscar("ANDROID_HOME", join(carpetaPersonal, deStudio.sdk), "el SDK de Android"),
  };
}
