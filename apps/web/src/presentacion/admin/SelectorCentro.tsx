import { ordenarArbol } from "@carrousel/dominio";
import { FalloDeCarga } from "../componentes/Cargando.js";
import { Selector } from "../componentes/Selector.js";
import { useCentros } from "./consultas.js";

const SANGRIA = "\u00a0\u00a0\u00a0";

/** Centros del subárbol del admin, con sangría según su nivel. */
export function SelectorCentro({ valor, alCambiar }: { valor: string; alCambiar: (id: string) => void }) {
  const centros = useCentros();
  // El selector está siempre: al ser obligatorio, no se puede enviar sin centro mientras carga.
  return (
    <>
      <Selector
        etiqueta="Centro de costo"
        vacio={centros.isPending ? "Cargando centros…" : "Elige un centro"}
        opciones={ordenarArbol(centros.data ?? []).map(({ id, codigo, nombre, nivel }) => ({
          valor: id,
          texto: `${SANGRIA.repeat(nivel)}${nombre} (${codigo})`,
        }))}
        valor={valor}
        alCambiar={alCambiar}
      />
      {centros.isError && !centros.data && (
        <FalloDeCarga error={centros.error} reintentar={() => void centros.refetch()} />
      )}
    </>
  );
}
