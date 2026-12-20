import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { consultarAjustes, consultarParques, consultarResumen } from "../../datos/jornadas.js";

export const CLAVE_RESUMEN = ["resumen"] as const;
export const CLAVE_AJUSTES = ["ajustes"] as const;
const CADA_CUANTO_MS = 15_000;

export const useResumen = () => useQuery({ queryKey: CLAVE_RESUMEN, queryFn: consultarResumen });
export const useAjustes = (id: string) =>
  useQuery({ queryKey: [...CLAVE_AJUSTES, id], queryFn: () => consultarAjustes(id) });
export const useParques = () => useQuery({ queryKey: ["parques"], queryFn: consultarParques });

/** Hora del dispositivo, solo para mostrar el tiempo transcurrido. */
export function useAhora(): Date {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    const reloj = setInterval(() => setAhora(new Date()), CADA_CUANTO_MS);
    return () => clearInterval(reloj);
  }, []);
  return ahora;
}
