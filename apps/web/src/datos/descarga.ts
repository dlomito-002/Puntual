/** Algunos navegadores siguen leyendo el archivo después del clic. */
const VIDA_DEL_ENLACE_MS = 60_000;

/** Guarda en el dispositivo un CSV hecho en la app: no pasa por ningún servidor. */
export function descargarCsv(nombre: string, contenido: string): void {
  const url = URL.createObjectURL(new Blob([contenido], { type: "text/csv;charset=utf-8" }));
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), VIDA_DEL_ENLACE_MS);
}
