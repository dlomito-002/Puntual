import type { TextareaHTMLAttributes } from "react";
import { ConEtiqueta } from "./ConEtiqueta.js";

interface Propiedades extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value" | "id"> {
  etiqueta: string;
  ayuda?: string;
  valor: string;
  alCambiar: (valor: string) => void;
  /** Por qué no vale lo escrito, o vacío si vale. `required` solo no basta: acepta un texto hecho de espacios. */
  comprobar?: (texto: string) => string;
}

export const AreaTexto = ({ etiqueta, ayuda, valor, alCambiar, comprobar, ...resto }: Propiedades) => (
  <ConEtiqueta etiqueta={etiqueta} ayuda={ayuda}>
    {(enlace) => (
      <textarea
        rows={4}
        {...resto}
        {...enlace}
        value={valor}
        onChange={({ target }) => {
          target.setCustomValidity(comprobar?.(target.value) ?? "");
          alCambiar(target.value);
        }}
      />
    )}
  </ConEtiqueta>
);
