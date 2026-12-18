import type { InputHTMLAttributes } from "react";
import { ConEtiqueta } from "./ConEtiqueta.js";

interface Propiedades extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "id"> {
  etiqueta: string;
  ayuda?: string;
  valor: string;
  alCambiar: (valor: string) => void;
}

export const Campo = ({ etiqueta, ayuda, valor, alCambiar, ...resto }: Propiedades) => (
  <ConEtiqueta etiqueta={etiqueta} ayuda={ayuda}>
    {(enlace) => (
      <input required {...resto} {...enlace} value={valor} onChange={(evento) => alCambiar(evento.target.value)} />
    )}
  </ConEtiqueta>
);
