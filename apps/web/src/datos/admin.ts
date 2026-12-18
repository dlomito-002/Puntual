import {
  type AltaPendiente,
  type Centro,
  esquemaAltasPendientes,
  esquemaCentros,
  esquemaInvitaciones,
  esquemaPuestos,
  type InvitacionPendiente,
  type Puesto,
  type Rol,
} from "@carrousel/esquemas";
import { z } from "zod";
import { pedir } from "./cliente.js";

/** Respuestas cuyo contenido no hace falta: basta con que la API diga que sí. */
const hecho = z.unknown();

/** Invitar espera a que salga el correo, y el servidor de correo puede tardar. */
const ESPERA_INVITACION_MS = 60_000;

export interface DatosInvitacion {
  email: string;
  nombre: string;
  rol: Rol;
  centroCostoId: string;
}

export const consultarAltas = (): Promise<AltaPendiente[]> => pedir(esquemaAltasPendientes, "GET", "/altas");

export const aprobarAlta = (id: string, datos: { centroCostoId: string; puestoId?: string }): Promise<unknown> =>
  pedir(hecho, "POST", `/altas/${id}/aprobar`, datos);

export const rechazarAlta = (id: string, motivo: string): Promise<unknown> =>
  pedir(hecho, "POST", `/altas/${id}/rechazar`, { motivo });

export const consultarInvitaciones = (): Promise<InvitacionPendiente[]> =>
  pedir(esquemaInvitaciones, "GET", "/invitaciones");

export const invitar = (datos: DatosInvitacion): Promise<unknown> =>
  pedir(hecho, "POST", "/invitaciones", datos, ESPERA_INVITACION_MS);

export const anularInvitacion = (id: string): Promise<unknown> => pedir(hecho, "DELETE", `/invitaciones/${id}`);

export const consultarCentros = (): Promise<Centro[]> => pedir(esquemaCentros, "GET", "/centros");

export const consultarPuestos = (): Promise<Puesto[]> => pedir(esquemaPuestos, "GET", "/puestos");
