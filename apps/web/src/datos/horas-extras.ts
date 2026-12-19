import {
  type CentroHabilitado,
  esquemaCentrosHabilitados,
  esquemaSolicitudes,
  esquemaSolicitudesPendientes,
  esquemaSolicitudHoras,
  type SolicitudHoras,
  type SolicitudPendiente,
} from "@carrousel/esquemas";
import { z } from "zod";
import { pedir } from "./cliente.js";

/** Respuestas cuyo contenido no hace falta: basta con que la API diga que sí. */
const hecho = z.unknown();

export interface DatosSolicitudHoras {
  parqueId: string;
  centroCostoId: string;
  inicio: Date;
  fin: Date;
  justificacion: string;
}

export const consultarSolicitudes = (): Promise<SolicitudHoras[]> => pedir(esquemaSolicitudes, "GET", "/solicitudes");

export const consultarCentrosHabilitados = (parqueId: string): Promise<CentroHabilitado[]> =>
  pedir(esquemaCentrosHabilitados, "GET", `/parques/${parqueId}/centros`);

export const solicitarHoras = (datos: DatosSolicitudHoras): Promise<SolicitudHoras> =>
  pedir(esquemaSolicitudHoras, "POST", "/solicitudes", datos);

export const cancelarSolicitud = (id: string): Promise<unknown> => pedir(hecho, "POST", `/solicitudes/${id}/cancelar`);

export const consultarSolicitudesPendientes = (): Promise<SolicitudPendiente[]> =>
  pedir(esquemaSolicitudesPendientes, "GET", "/solicitudes/pendientes");

export const aprobarSolicitud = (id: string, comentario: string): Promise<unknown> =>
  pedir(hecho, "POST", `/solicitudes/${id}/aprobar`, { comentario });

export const rechazarSolicitud = (id: string, comentario: string): Promise<unknown> =>
  pedir(hecho, "POST", `/solicitudes/${id}/rechazar`, { comentario });
