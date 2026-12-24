const HUECO = "__URL_APP__";

/**
 * Capacitor sirve la página de error desde `https://localhost`, no desde la web
 * publicada: la dirección a la que volver tiene que ir escrita en ella. `urlApp` ya está validada (es un origen).
 */
export function conDireccion(plantilla: string, urlApp: string): string {
  if (!plantilla.includes(HUECO)) {
    throw new Error(`La plantilla no tiene ${HUECO}`);
  }
  return plantilla.replaceAll(HUECO, urlApp);
}
