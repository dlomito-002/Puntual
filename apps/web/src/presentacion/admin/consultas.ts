import { useQuery } from "@tanstack/react-query";
import { consultarAltas, consultarCentros, consultarInvitaciones, consultarPuestos } from "../../datos/admin.js";

export const CLAVE_ALTAS = ["altas"] as const;
export const CLAVE_INVITACIONES = ["invitaciones"] as const;
const CADA_CUANTO_MS = 30_000;

/** Vuelve a preguntar sola hasta que llegue el tiempo real (Fase 4). */
export const useAltas = () =>
  useQuery({ queryKey: CLAVE_ALTAS, queryFn: consultarAltas, refetchInterval: CADA_CUANTO_MS });
export const useInvitaciones = () => useQuery({ queryKey: CLAVE_INVITACIONES, queryFn: consultarInvitaciones });
export const useCentros = () => useQuery({ queryKey: ["centros"], queryFn: consultarCentros });
export const usePuestos = () => useQuery({ queryKey: ["puestos"], queryFn: consultarPuestos });
