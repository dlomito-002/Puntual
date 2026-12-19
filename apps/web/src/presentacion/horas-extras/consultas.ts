import { useQuery } from "@tanstack/react-query";
import { consultarCentrosHabilitados, consultarSolicitudes } from "../../datos/horas-extras.js";

export const CLAVE_SOLICITUDES = ["solicitudes"] as const;

export const useSolicitudes = () => useQuery({ queryKey: CLAVE_SOLICITUDES, queryFn: consultarSolicitudes });

/** RN-23: los centros dependen del lugar. Sin lugar no se pide nada. */
export const useCentrosHabilitados = (parqueId: string) =>
  useQuery({
    queryKey: ["centros-habilitados", parqueId],
    queryFn: () => consultarCentrosHabilitados(parqueId),
    enabled: parqueId !== "",
  });
