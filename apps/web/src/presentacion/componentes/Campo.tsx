import { type InputHTMLAttributes, useId } from "react";

interface Propiedades extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "id"> {
  etiqueta: string;
  ayuda?: string;
  valor: string;
  alCambiar: (valor: string) => void;
}

export function Campo({ etiqueta, ayuda, valor, alCambiar, ...resto }: Propiedades) {
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input
        required
        {...resto}
        id={id}
        value={valor}
        aria-describedby={ayuda ? idAyuda : undefined}
        onChange={(evento) => alCambiar(evento.target.value)}
      />
      {ayuda && (
        <p className="ayuda" id={idAyuda}>
          {ayuda}
        </p>
      )}
    </div>
  );
}
