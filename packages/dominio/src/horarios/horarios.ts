import { desfase } from "../tiempo/zona.js";

const DIAS_POR_SEMANA = 7;

/** Día ISO (1 = lunes, 7 = domingo) que es en la zona de la empresa. */
export function diaSemana(instante: Date, zona: string): number {
  const local = new Date(instante.getTime() + desfase(instante.getTime(), zona));
  return local.getUTCDay() || DIAS_POR_SEMANA;
}

/** El turno termina al día siguiente. Horas «HH:MM», que se comparan como texto. */
export const esNocturno = ({ entrada, salida }: { entrada: string; salida: string }): boolean => salida < entrada;
