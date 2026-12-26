import { enLaApk, guardarCsvEnElTelefono } from "./nativo.js";

/** Algunos navegadores siguen leyendo el archivo después del clic. */
const VIDA_DEL_ENLACE_MS = 60_000;

/** Guarda en el dispositivo un CSV hecho en la app: no pasa por ningún servidor. */
export async function descargarCsv(nombre: string, contenido: string): Promise<void> {
  if (!enLaApk()) {
    descargarEnElNavegador(nombre, contenido);
    return;
  }
  try {
    await guardarCsvEnElTelefono(nombre, contenido);
  } catch {
    // Sin espacio, por ejemplo, o una APK anterior a la 8c, que no sabe hacerlo.
    throw new Error("No se pudo guardar el archivo. Inténtalo de nuevo o descárgalo desde el navegador.");
  }
}

function descargarEnElNavegador(nombre: string, contenido: string): void {
  const url = URL.createObjectURL(new Blob([contenido], { type: "text/csv;charset=utf-8" }));
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), VIDA_DEL_ENLACE_MS);
}
