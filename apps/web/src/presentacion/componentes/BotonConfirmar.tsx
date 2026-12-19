import { useState } from "react";

interface Propiedades {
  texto: string;
  /** Lo que muestra tras el primer toque. Sin él, actúa a la primera. */
  confirmacion?: string | undefined;
  /** Completa el nombre accesible: «Anular» + «la de Eva». */
  complemento: string;
  disabled: boolean;
  alConfirmar: () => void;
}

/** Botón que pide un segundo toque antes de perder algo. */
export function BotonConfirmar({ texto, confirmacion, complemento, disabled, alConfirmar }: Propiedades) {
  const [confirmando, setConfirmando] = useState(false);
  const visible = confirmando && confirmacion ? confirmacion : texto;
  const tocar = (): void => {
    if (confirmacion && !confirmando) {
      setConfirmando(true);
      return;
    }
    setConfirmando(false);
    alConfirmar();
  };
  return (
    <button
      type="button"
      className="boton boton-secundario"
      aria-label={`${visible} ${complemento}`}
      disabled={disabled}
      onClick={tocar}
      onBlur={() => setConfirmando(false)}
    >
      <span aria-live="polite">{visible}</span>
    </button>
  );
}
