export interface NodoCentro {
  id: string;
  padreId: string | null;
}

/**
 * Centros en orden de árbol (cada uno seguido de sus hijos), con su nivel. Un
 * centro cuyo padre no está en la lista es una raíz: el admin solo ve su subárbol.
 */
export function ordenarArbol<C extends NodoCentro>(centros: readonly C[]): (C & { nivel: number })[] {
  const ids = new Set(centros.map(({ id }) => id));
  const padreVisible = ({ padreId }: C): string | null => (padreId !== null && ids.has(padreId) ? padreId : null);
  const recorrer = (padre: string | null, nivel: number): (C & { nivel: number })[] =>
    centros
      .filter((centro) => padreVisible(centro) === padre)
      .flatMap((centro) => [{ ...centro, nivel }, ...recorrer(centro.id, nivel + 1)]);
  return recorrer(null, 0);
}
