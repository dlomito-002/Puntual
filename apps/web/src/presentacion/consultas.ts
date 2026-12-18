import type { Estado } from "@carrousel/esquemas";
import { MutationCache, QueryCache, QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { consultarEstado } from "../datos/acceso.js";
import { ErrorServidor } from "../datos/cliente.js";

export const CLAVE_ESTADO = ["estado"] as const;
const REINTENTOS_SIN_CONEXION = 2;

/** Errores que significan que la pantalla actual ya no corresponde a la persona (RNF-03). */
const CAMBIAN_EL_ESTADO = new Set(["SIN_SESION", "SESION_INVALIDA", "SESION_OBSOLETA", "SIN_PERFIL", "ACCESO_BLOQUEADO"]);

export function crearClienteConsultas(): QueryClient {
  const revisarEstado = (error: Error): void => {
    if (error instanceof ErrorServidor && CAMBIAN_EL_ESTADO.has(error.codigo)) {
      void cliente.invalidateQueries({ queryKey: CLAVE_ESTADO });
    }
  };
  const cliente: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: revisarEstado }),
    mutationCache: new MutationCache({ onError: revisarEstado }),
    defaultOptions: {
      queries: {
        // "always": sin red queremos el error a la vista, no una espera sin fin.
        networkMode: "always",
        retry: (fallos, error) =>
          fallos < REINTENTOS_SIN_CONEXION && error instanceof ErrorServidor && error.codigo === "SIN_CONEXION",
      },
      // Sus variables llevan contraseñas y tokens: no se guardan al salir de la pantalla.
      mutations: { networkMode: "always", gcTime: 0 },
    },
  });
  return cliente;
}

export const useEstado = (opciones: { cadaMs?: number | false } = {}) =>
  useQuery({ queryKey: CLAVE_ESTADO, queryFn: consultarEstado, refetchInterval: opciones.cadaMs ?? false });

/** Cambia de persona: descarta todo lo que se había cargado para la anterior (teléfonos compartidos). */
export function useFijarEstado(): (estado: Estado) => Promise<void> {
  const cliente = useQueryClient();
  return useCallback(
    async (estado) => {
      await cliente.cancelQueries();
      cliente.removeQueries({ predicate: (consulta) => consulta.queryKey[0] !== CLAVE_ESTADO[0] });
      cliente.setQueryData(CLAVE_ESTADO, estado);
    },
    [cliente],
  );
}
