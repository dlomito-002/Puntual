import { desfase, instanteEnZona } from "./zona.js";

/** Lo que da un campo de fecha y hora del navegador. */
const FECHA_Y_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
/** B3: las horas extras de una solicitud caben en un día. */
const RANGO_MAXIMO_MS = 86_400_000;

/** RN-33: instante de una hora escrita en la zona de la empresa («2026-12-14T18:00»). Null si no es una fecha real. */
export function instanteDesdeLocal(texto: string, zona: string): Date | null {
  if (!FECHA_Y_HORA.test(texto)) {
    return null;
  }
  const local = new Date(`${texto}Z`);
  // Date admite el 30 de febrero y lo pasa a marzo.
  if (Number.isNaN(local.getTime()) || !local.toISOString().startsWith(texto)) {
    return null;
  }
  return instanteEnZona(local.getTime(), zona);
}

/** RN-33: lo contrario, para rellenar ese campo: «2026-12-14T18:00», sin los segundos. */
export function localDesdeInstante(instante: Date, zona: string): string {
  const local = new Date(instante.getTime() + desfase(instante.getTime(), zona));
  return local.toISOString().slice(0, "AAAA-MM-DDTHH:MM".length);
}

/**
 * Como `instanteDesdeLocal`, pero si coincide con una de esas marcas devuelve la
 * marca: el campo no tiene segundos, y lo escrito empezaría antes que ella.
 */
export function instanteEscrito(texto: string, zona: string, marcas: readonly Date[]): Date | null {
  return marcas.find((marca) => localDesdeInstante(marca, zona) === texto) ?? instanteDesdeLocal(texto, zona);
}

/** B3: el fin es posterior al inicio y no hay más de 24 horas. El servidor lo vuelve a comprobar. */
export function rangoValido(inicio: Date, fin: Date): boolean {
  const duracion = fin.getTime() - inicio.getTime();
  return duracion > 0 && duracion <= RANGO_MAXIMO_MS;
}
