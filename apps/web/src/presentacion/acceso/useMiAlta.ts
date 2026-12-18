import { useQuery } from "@tanstack/react-query";
import { consultarMiAlta } from "../../datos/acceso.js";

export const CLAVE_MI_ALTA = ["mi-alta"] as const;
const CADA_CUANTO_MS = 15_000;

/** Con una solicitud pendiente vuelve a preguntar sola: así se ve el rechazo sin recargar. */
export const useMiAlta = () =>
  useQuery({
    queryKey: CLAVE_MI_ALTA,
    queryFn: consultarMiAlta,
    refetchInterval: ({ state }) => (state.data?.solicitud?.estado === "pendiente" ? CADA_CUANTO_MS : false),
  });
