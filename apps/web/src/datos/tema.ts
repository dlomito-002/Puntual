import { pintarBarras } from "./nativo.js";

export const TEMAS = ["automatico", "claro", "oscuro"] as const;
export type Tema = (typeof TEMAS)[number];

const CLAVE = "carrousel.tema";

const esTema = (valor: unknown): valor is Tema => TEMAS.some((tema) => tema === valor);

/** Preferencia de este dispositivo. Sin almacenamiento (modo privado estricto) vale la automática. */
export function leerTema(): Tema {
  try {
    const guardado = localStorage.getItem(CLAVE);
    return esTema(guardado) ? guardado : "automatico";
  } catch {
    return "automatico";
  }
}

/** El CSS decide los colores a partir de `data-tema`; sin él sigue al sistema. */
export function aplicarTema(tema: Tema): void {
  document.documentElement.dataset["tema"] = tema;
  pintarBarras(tema);
}

export function guardarTema(tema: Tema): void {
  aplicarTema(tema);
  try {
    localStorage.setItem(CLAVE, tema);
  } catch {
    // Se aplica igual; solo no se recordará la próxima vez.
  }
}
