import { useQuery } from "@tanstack/react-query";
import { consultarEquipo, consultarHorario, consultarMiHorario } from "../../datos/horarios.js";

export const CLAVE_MI_HORARIO = ["mi-horario"] as const;
/** La lista del equipo y el horario de cada persona: la lista dice cuántos días tiene cada una. */
export const CLAVE_HORARIOS = ["horarios"] as const;

export const useMiHorario = () => useQuery({ queryKey: CLAVE_MI_HORARIO, queryFn: consultarMiHorario });
export const useEquipo = () => useQuery({ queryKey: [...CLAVE_HORARIOS, "equipo"], queryFn: consultarEquipo });

/** Sin caché: al editar se guarda la semana entera, y partir de una copia vieja desharía cambios de otro admin. */
export const useHorario = (personaId: string) =>
  useQuery({ queryKey: [...CLAVE_HORARIOS, personaId], queryFn: () => consultarHorario(personaId), gcTime: 0 });
