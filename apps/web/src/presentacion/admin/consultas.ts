import type { Periodo } from "@carrousel/dominio";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { consultarAltas, consultarCentros, consultarInvitaciones, consultarPuestos } from "../../datos/admin.js";
import { consultarEmpresa } from "../../datos/empresa.js";
import { consultarReporte, consultarSolicitudesPendientes } from "../../datos/horas-extras.js";
import { consultarCumplimiento, type FiltroCumplimiento } from "../../datos/jornadas.js";
import { consultarParquesEmpresa } from "../../datos/parques.js";
import { consultarPersonas } from "../../datos/personas.js";

export const CLAVE_ALTAS = ["altas"] as const;
export const CLAVE_APROBACIONES = ["aprobaciones"] as const;
export const CLAVE_CUMPLIMIENTO = ["cumplimiento"] as const;
export const CLAVE_EMPRESA = ["empresa"] as const;
export const CLAVE_INVITACIONES = ["invitaciones"] as const;
/** No es `["parques"]`: esa es la lista para marcar, con otro contenido. */
export const CLAVE_PARQUES_EMPRESA = ["parques-empresa"] as const;
export const CLAVE_PERSONAS = ["personas"] as const;
export const CLAVE_REPORTE = ["reporte"] as const;

export const useAltas = () => useQuery({ queryKey: CLAVE_ALTAS, queryFn: consultarAltas });
export const useAprobaciones = () => useQuery({ queryKey: CLAVE_APROBACIONES, queryFn: consultarSolicitudesPendientes });
export const useEmpresa = () => useQuery({ queryKey: CLAVE_EMPRESA, queryFn: consultarEmpresa });
export const useInvitaciones = () => useQuery({ queryKey: CLAVE_INVITACIONES, queryFn: consultarInvitaciones });
export const useParquesEmpresa = () => useQuery({ queryKey: CLAVE_PARQUES_EMPRESA, queryFn: consultarParquesEmpresa });
export const usePersonas = () => useQuery({ queryKey: CLAVE_PERSONAS, queryFn: consultarPersonas });
export const useCentros = () => useQuery({ queryKey: ["centros"], queryFn: consultarCentros });
export const usePuestos = () => useQuery({ queryKey: ["puestos"], queryFn: consultarPuestos });

/** C8. */
export const useReporte = (periodo: Periodo) =>
  useQuery({ queryKey: [...CLAVE_REPORTE, periodo], queryFn: () => consultarReporte(periodo) });

/** C4: por páginas, de la más reciente a la más antigua. */
export const useCumplimiento = (filtro: FiltroCumplimiento) =>
  useInfiniteQuery({
    queryKey: [...CLAVE_CUMPLIMIENTO, filtro],
    queryFn: ({ pageParam }) => consultarCumplimiento(filtro, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: ({ siguiente }) => siguiente,
  });

/** Cuántas cosas esperan una decisión del admin. */
export function usePendientes(): { altas: number; aprobaciones: number } {
  const altas = useAltas();
  const aprobaciones = useAprobaciones();
  return { altas: altas.data?.length ?? 0, aprobaciones: aprobaciones.data?.length ?? 0 };
}
