import {
  type Cumplimiento,
  esquemaAjustes,
  esquemaCumplimiento,
  esquemaJornada,
  esquemaParques,
  esquemaResumen,
  type HistorialAjustes,
  type Jornada,
  type Parque,
  type Resumen,
} from "@carrousel/esquemas";
import { z } from "zod";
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

/** RN-20. La hora que no se indica se queda como está. */
export interface DatosAjuste {
  /** La de la jornada que se tenía delante. */
  version: string;
  entradaEn?: Date;
  salidaEn?: Date;
  motivo: string;
}

export const ajustarJornada = (id: string, datos: DatosAjuste): Promise<unknown> =>
  pedir(z.unknown(), "POST", `/equipo/jornadas/${id}/ajuste`, datos);

export const consultarAjustes = (id: string): Promise<HistorialAjustes> =>
  pedir(esquemaAjustes, "GET", `/jornadas/${id}/ajustes`);

export const marcarEntrada = (parqueId: string, posicion: Posicion): Promise<Jornada> =>
  pedir(esquemaJornada, "POST", "/jornadas/entrada", { parqueId, ...posicion });

export const marcarSalida = (posicion: Posicion): Promise<Jornada> =>
  pedir(esquemaJornada, "POST", "/jornadas/salida", { ...posicion });
