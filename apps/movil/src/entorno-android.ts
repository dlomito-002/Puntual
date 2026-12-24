import { join } from "node:path";

export interface EntornoAndroid {
  JAVA_HOME: string;
  ANDROID_HOME: string;
}

const JAVA_DE_ANDROID_STUDIO = "/Applications/Android Studio.app/Contents/jbr/Contents/Home";

/** Dónde están el JDK y el SDK: lo que diga el entorno o, si no dice nada, lo que instala Android Studio en un Mac. */
export function entornoAndroid(
  entorno: Record<string, string | undefined>,
  carpetaPersonal: string,
  existe: (ruta: string) => boolean,
): EntornoAndroid {
  const buscar = (variable: keyof EntornoAndroid, porDefecto: string, que: string): string => {
    const ruta = entorno[variable] || porDefecto;
    if (!existe(ruta)) {
      throw new Error(`No se encuentra ${que}. Indica su carpeta en ${variable}.`);
    }
    return ruta;
  };
  return {
    JAVA_HOME: buscar("JAVA_HOME", JAVA_DE_ANDROID_STUDIO, "el JDK (21 o posterior)"),
    ANDROID_HOME: buscar("ANDROID_HOME", join(carpetaPersonal, "Library/Android/sdk"), "el SDK de Android"),
  };
}
