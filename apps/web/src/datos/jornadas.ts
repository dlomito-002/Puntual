import {
  type Cumplimiento,
  esquemaCumplimiento,
  esquemaJornada,
  esquemaParques,
  esquemaResumen,
  type Jornada,
  type Parque,
  type Resumen,
} from "@carrousel/esquemas";
import { pedir } from "./cliente.js";
import type { Posicion } from "./ubicacion.js";

export const consultarResumen = (): Promise<Resumen> => pedir(esquemaResumen, "GET", "/jornadas/resumen");

export const consultarParques = (): Promise<Parque[]> => pedir(esquemaParques, "GET", "/parques");

export interface FiltroCumplimiento {
  /** Vacío: todo el equipo. */
  persona: string;
  /** Solo lo que tiene incidencias o marcajes fuera del parque. */
  revisar: boolean;
}

/** `antes`: el `siguiente` de la página anterior. */
export function consultarCumplimiento({ persona, revisar }: FiltroCumplimiento, antes: string | null): Promise<Cumplimiento> {
  const consulta = new URLSearchParams({
    ...(persona && { persona }),
    ...(revisar && { revisar: "true" }),
    ...(antes && { antes }),
  }).toString();
  return pedir(esquemaCumplimiento, "GET", `/equipo/jornadas${consulta && `?${consulta}`}`);
}

export const marcarEntrada = (parqueId: string, posicion: Posicion): Promise<Jornada> =>
  pedir(esquemaJornada, "POST", "/jornadas/entrada", { parqueId, ...posicion });

export const marcarSalida = (posicion: Posicion): Promise<Jornada> =>
  pedir(esquemaJornada, "POST", "/jornadas/salida", { ...posicion });
