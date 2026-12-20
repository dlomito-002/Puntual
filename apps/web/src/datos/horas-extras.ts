import type { Periodo } from "@carrousel/dominio";
import {
  type CentroHabilitado,
  esquemaCentrosHabilitados,
  esquemaHorasDetectadas,
  esquemaReporteHoras,
  esquemaSolicitudes,
  esquemaSolicitudesPendientes,
  esquemaSolicitudHoras,
  type HorasDelReporte,
  type HorasDetectadas,
  type SolicitudHoras,
  type SolicitudPendiente,
} from "@carrousel/esquemas";
import { z } from "zod";
import { pedir } from "./cliente.js";

/** Respuestas cuyo contenido no hace falta: basta con que la API diga que sí. */
const hecho = z.unknown();

export interface DatosSolicitudHoras {
  parqueId: string;
  /** RN-25: la jornada ya trabajada que las respalda. */
  jornadaId?: string;
  centroCostoId: string;
  inicio: Date;
  fin: Date;
  justificacion: string;
}

export const consultarSolicitudes = (): Promise<SolicitudHoras[]> => pedir(esquemaSolicitudes, "GET", "/solicitudes");

export const consultarCentrosHabilitados = (parqueId: string): Promise<CentroHabilitado[]> =>
  pedir(esquemaCentrosHabilitados, "GET", `/parques/${parqueId}/centros`);

/** RN-23: los del lugar de una jornada propia, aunque ya no esté en su alcance. */
export const consultarCentrosDeJornada = (jornadaId: string): Promise<CentroHabilitado[]> =>
  pedir(esquemaCentrosHabilitados, "GET", `/jornadas/${jornadaId}/centros`);

export const consultarDetectadas = (): Promise<HorasDetectadas[]> =>
  pedir(esquemaHorasDetectadas, "GET", "/jornadas/detectadas");

export const solicitarHoras = (datos: DatosSolicitudHoras): Promise<SolicitudHoras> =>
  pedir(esquemaSolicitudHoras, "POST", "/solicitudes", datos);

export const cancelarSolicitud = (id: string): Promise<unknown> => pedir(hecho, "POST", `/solicitudes/${id}/cancelar`);

export const consultarSolicitudesPendientes = (): Promise<SolicitudPendiente[]> =>
  pedir(esquemaSolicitudesPendientes, "GET", "/solicitudes/pendientes");

/** C8: todas las del periodo. Los totales y el CSV se calculan con ellas en `packages/dominio`. */
export const consultarReporte = ({ desde, hasta }: Periodo): Promise<HorasDelReporte[]> =>
  pedir(esquemaReporteHoras, "GET", `/solicitudes/reporte?${new URLSearchParams({ desde, hasta }).toString()}`);

export const aprobarSolicitud = (id: string, comentario: string): Promise<unknown> =>
  pedir(hecho, "POST", `/solicitudes/${id}/aprobar`, { comentario });

export const rechazarSolicitud = (id: string, comentario: string): Promise<unknown> =>
  pedir(hecho, "POST", `/solicitudes/${id}/rechazar`, { comentario });
