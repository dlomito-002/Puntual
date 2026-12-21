import type { Coordenadas } from "./distancia.js";

/** Dos números con punto decimal, separados por coma, punto y coma o espacios: «14.634915, -90.506882». */
const PAREJA = /^\s*(-?\d+(?:\.\d+)?)(\s*[,;]\s*|\s+)(-?\d+(?:\.\d+)?)\s*$/;

const LATITUD_MAXIMA = 90;
const LONGITUD_MAXIMA = 180;

/**
 * C6: la ubicación de un parque pegada tal como la copia un mapa. Null si no
 * son dos coordenadas válidas. No acepta coma decimal: «14,5» podría ser un
 * solo número escrito a la española, así que una coma pegada a dos enteros no
 * se toma por separación.
 */
export function leerCoordenadas(texto: string): Coordenadas | null {
  const partes = PAREJA.exec(texto);
  if (!partes) {
    return null;
  }
  const [, primero = "", separacion, segundo = ""] = partes;
  if (separacion === "," && !primero.includes(".") && !segundo.includes(".")) {
    return null;
  }
  const latitud = Number(primero);
  const longitud = Number(segundo);
  if (Math.abs(latitud) > LATITUD_MAXIMA || Math.abs(longitud) > LONGITUD_MAXIMA) {
    return null;
  }
  return { latitud, longitud };
}
