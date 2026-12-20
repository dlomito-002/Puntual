import { useQuery } from "@tanstack/react-query";
import { consultarMiPerfil } from "../../datos/acceso.js";

export const CLAVE_MI_PERFIL = ["mi-perfil"] as const;

export const useMiPerfil = () => useQuery({ queryKey: CLAVE_MI_PERFIL, queryFn: consultarMiPerfil });
