import type { AltaPendiente } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CLAVE_ALTAS } from "./consultas.js";

/** Aprueba o rechaza un alta y la quita de la bandeja sin esperar a que se vuelva a cargar. */
export function useResolverAlta<D>(alta: AltaPendiente, resolver: (id: string, datos: D) => Promise<unknown>) {
  const cliente = useQueryClient();
  const resolucion = useMutation({
    mutationFn: (datos: D) => resolver(alta.id, datos),
    onSuccess: () => {
      cliente.setQueryData<AltaPendiente[]>(CLAVE_ALTAS, (altas) => altas?.filter(({ id }) => id !== alta.id));
    },
    onSettled: () => cliente.invalidateQueries({ queryKey: CLAVE_ALTAS }),
  });
  return {
    enviando: resolucion.isPending,
    error: resolucion.error,
    /** `alTerminar` no se llama si el admin ya volvió: no debe cerrarle la solicitud que abriera después. */
    enviar: (datos: D, alTerminar: () => void): void => resolucion.mutate(datos, { onSuccess: alTerminar }),
  };
}
