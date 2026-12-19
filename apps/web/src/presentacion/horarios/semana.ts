import { esNocturno } from "@carrousel/dominio";

/** Desde el lunes, como en la base de datos: el lunes es el 1. */
const NOMBRES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"] as const;

export const SEMANA = NOMBRES.map((nombre, i) => ({
  dia: i + 1,
  nombre,
  siguiente: (NOMBRES[i + 1] ?? NOMBRES[0]).toLowerCase(),
}));

/** Aviso de un turno que termina al día siguiente, o null si termina el mismo. */
export function avisoNocturno(dia: number, horas: { entrada: string; salida: string }): string | null {
  const siguiente = SEMANA[dia - 1]?.siguiente;
  return siguiente && esNocturno(horas) ? `Turno nocturno: termina el ${siguiente}.` : null;
}
