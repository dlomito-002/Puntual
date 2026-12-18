import type { SelectHTMLAttributes } from "react";
import { ConEtiqueta } from "./ConEtiqueta.js";

interface Propiedades extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value" | "id"> {
  etiqueta: string;
  ayuda?: string;
  /** Texto de la opción sin valor. */
  vacio: string;
  opciones: readonly { valor: string; texto: string }[];
  valor: string;
  alCambiar: (valor: string) => void;
}

export const Selector = ({ etiqueta, ayuda, vacio, opciones, valor, alCambiar, ...resto }: Propiedades) => (
  <ConEtiqueta etiqueta={etiqueta} ayuda={ayuda}>
    {(enlace) => (
      <select required {...resto} {...enlace} value={valor} onChange={(evento) => alCambiar(evento.target.value)}>
        <option value="">{vacio}</option>
        {opciones.map((opcion) => (
          <option key={opcion.valor} value={opcion.valor}>
            {opcion.texto}
          </option>
        ))}
      </select>
    )}
  </ConEtiqueta>
);
