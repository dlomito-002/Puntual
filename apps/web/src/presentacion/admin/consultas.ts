import { useQuery } from "@tanstack/react-query";
import { consultarAltas, consultarCentros, consultarInvitaciones, consultarPuestos } from "../../datos/admin.js";
import { consultarSolicitudesPendientes } from "../../datos/horas-extras.js";

export const CLAVE_ALTAS = ["altas"] as const;
export const CLAVE_APROBACIONES = ["aprobaciones"] as const;
export const CLAVE_INVITACIONES = ["invitaciones"] as const;

export const useAltas = () => useQuery({ queryKey: CLAVE_ALTAS, queryFn: consultarAltas });
export const useAprobaciones = () => useQuery({ queryKey: CLAVE_APROBACIONES, queryFn: consultarSolicitudesPendientes });
export const useInvitaciones = () => useQuery({ queryKey: CLAVE_INVITACIONES, queryFn: consultarInvitaciones });
export const useCentros = () => useQuery({ queryKey: ["centros"], queryFn: consultarCentros });
export const usePuestos = () => useQuery({ queryKey: ["puestos"], queryFn: consultarPuestos });

/** Cuántas cosas esperan una decisión del admin. */
export function usePendientes(): { altas: number; aprobaciones: number } {
  const altas = useAltas();
  const aprobaciones = useAprobaciones();
  return { altas: altas.data?.length ?? 0, aprobaciones: aprobaciones.data?.length ?? 0 };
}
