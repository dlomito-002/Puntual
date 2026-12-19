import { esquemaEquipo, esquemaHorario, type PersonaDelEquipo, type Turno } from "@carrousel/esquemas";
import { pedir } from "./cliente.js";

export const consultarMiHorario = (): Promise<Turno[]> => pedir(esquemaHorario, "GET", "/horario");

export const consultarEquipo = (): Promise<PersonaDelEquipo[]> => pedir(esquemaEquipo, "GET", "/equipo");

export const consultarHorario = (personaId: string): Promise<Turno[]> =>
  pedir(esquemaHorario, "GET", `/equipo/${personaId}/horario`);

/** Sustituye la semana entera: los días que no van se quedan sin horario. */
export const guardarHorario = (personaId: string, dias: readonly Turno[]): Promise<Turno[]> =>
  pedir(esquemaHorario, "PUT", `/equipo/${personaId}/horario`, { dias });
