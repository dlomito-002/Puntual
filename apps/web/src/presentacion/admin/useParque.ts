import type { ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type CambiosParque, cambiarCentroDelParque, crearParque, editarParque } from "../../datos/parques.js";
import { CLAVE_PARQUES_EMPRESA } from "./consultas.js";

const sinNada = (): void => undefined;

/** El parque tal como lo devolvió el servidor, en su sitio de la lista. */
const conParque = (parques: readonly ParqueDeLaEmpresa[], parque: ParqueDeLaEmpresa): ParqueDeLaEmpresa[] =>
  [...parques.filter(({ id }) => id !== parque.id), parque].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

/** Con mala cobertura volver a cargar la lista tarda: enseña ya lo que respondió el servidor, y luego la recarga. */
function useListaParques() {
  const cliente = useQueryClient();
  return {
    apuntar: (parque: ParqueDeLaEmpresa): void => {
      cliente.setQueryData<ParqueDeLaEmpresa[]>(CLAVE_PARQUES_EMPRESA, (parques) => parques && conParque(parques, parque));
    },
    recargar: (): void => void cliente.invalidateQueries({ queryKey: CLAVE_PARQUES_EMPRESA }),
  };
}

/**
 * C6. Lo que cierra la pantalla va en la llamada a `mutate`, no en las opciones
 * de `useMutation`: no se llama si ya salió de ella y no le cierra lo que abriera después.
 */
export function useCrearParque() {
  const { apuntar, recargar } = useListaParques();
  const { mutate, isPending, error } = useMutation({ mutationFn: crearParque, onSuccess: apuntar, onSettled: recargar });
  return { mutate, enviando: isPending, error };
}

export function useEditarParque(id: string) {
  const { apuntar, recargar } = useListaParques();
  const { mutate, isPending, error, variables, reset } = useMutation({
    mutationFn: (cambios: CambiosParque) => editarParque(id, cambios),
    onSuccess: apuntar,
    onSettled: recargar,
  });
  return {
    enviando: isPending,
    error,
    reset,
    /** El último envío fue desactivarlo: su error va junto a ese botón. */
    esDesactivar: variables?.activo === false,
    enviar: (cambios: CambiosParque, alTerminar: (parque: ParqueDeLaEmpresa) => void): void =>
      mutate(cambios, { onSuccess: alTerminar }),
  };
}

export function useCambiarCentro(id: string) {
  const { apuntar, recargar } = useListaParques();
  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: ({ centroId, activo }: { centroId: string; activo: boolean }) => cambiarCentroDelParque(id, centroId, activo),
    onSuccess: apuntar,
    onSettled: recargar,
  });
  return {
    enviando: isPending,
    error,
    reset,
    enviar: (centroId: string, activo: boolean, alTerminar: () => void = sinNada): void =>
      mutate({ centroId, activo }, { onSuccess: alTerminar }),
  };
}
