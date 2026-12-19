import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";

/** Resuelve un elemento de una bandeja y lo quita de ella sin esperar a que se vuelva a cargar. */
export function useResolver<D>(bandeja: QueryKey, id: string, resolver: (id: string, datos: D) => Promise<unknown>) {
  const cliente = useQueryClient();
  const resolucion = useMutation({
    mutationFn: (datos: D) => resolver(id, datos),
    onSuccess: () => {
      cliente.setQueryData<{ id: string }[]>(bandeja, (elementos) => elementos?.filter((elemento) => elemento.id !== id));
    },
    // Sin esperarla: el menú también muestra la bandeja, y con mala cobertura retrasaría el resultado.
    onSettled: () => void cliente.invalidateQueries({ queryKey: bandeja }),
  });
  return {
    enviando: resolucion.isPending,
    error: resolucion.error,
    /** `alTerminar` no se llama si el admin ya volvió: no debe cerrarle lo que abriera después. */
    enviar: (datos: D, alTerminar: () => void): void => resolucion.mutate(datos, { onSuccess: alTerminar }),
  };
}
