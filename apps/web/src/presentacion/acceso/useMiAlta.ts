import { useQuery } from "@tanstack/react-query";
import { consultarMiAlta } from "../../datos/acceso.js";

export const CLAVE_MI_ALTA = ["mi-alta"] as const;

export const useMiAlta = () => useQuery({ queryKey: CLAVE_MI_ALTA, queryFn: consultarMiAlta });
