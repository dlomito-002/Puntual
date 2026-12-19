import { useQuery } from "@tanstack/react-query";
import { consultarAltas, consultarCentros, consultarInvitaciones, consultarPuestos } from "../../datos/admin.js";

export const CLAVE_ALTAS = ["altas"] as const;
export const CLAVE_INVITACIONES = ["invitaciones"] as const;

export const useAltas = () => useQuery({ queryKey: CLAVE_ALTAS, queryFn: consultarAltas });
export const useInvitaciones = () => useQuery({ queryKey: CLAVE_INVITACIONES, queryFn: consultarInvitaciones });
export const useCentros = () => useQuery({ queryKey: ["centros"], queryFn: consultarCentros });
export const usePuestos = () => useQuery({ queryKey: ["puestos"], queryFn: consultarPuestos });
