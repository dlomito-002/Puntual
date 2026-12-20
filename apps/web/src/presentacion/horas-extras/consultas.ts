import { useQuery } from "@tanstack/react-query";
import {
  consultarCentrosDeJornada,
  consultarCentrosHabilitados,
  consultarDetectadas,
  consultarSolicitudes,
} from "../../datos/horas-extras.js";

export const CLAVE_SOLICITUDES = ["solicitudes"] as const;
export const CLAVE_DETECTADAS = ["horas-detectadas"] as const;

export const useSolicitudes = () => useQuery({ queryKey: CLAVE_SOLICITUDES, queryFn: consultarSolicitudes });

export const useDetectadas = () => useQuery({ queryKey: CLAVE_DETECTADAS, queryFn: consultarDetectadas });

/** RN-23: los centros dependen del lugar. Sin lugar no se pide nada. */
export const useCentrosHabilitados = (parqueId: string) =>
  useQuery({
    queryKey: ["centros-habilitados", parqueId],
    queryFn: () => consultarCentrosHabilitados(parqueId),
    enabled: parqueId !== "",
  });

export const useCentrosDeJornada = (jornadaId: string) =>
  useQuery({
    queryKey: ["centros-de-jornada", jornadaId],
    queryFn: () => consultarCentrosDeJornada(jornadaId),
  });
