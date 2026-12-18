import type { FormEvent, ReactNode } from "react";
import { AvisoError } from "./Aviso.js";

interface Propiedades {
  alEnviar: () => void;
  enviando: boolean;
  error: Error | null;
  boton: string;
  textoEnviando?: string;
  children?: ReactNode;
}

/** Mientras se envía ignora otros envíos: un doble toque no repite la acción. */
export function Formulario({ alEnviar, enviando, error, boton, textoEnviando = "Un momento…", children }: Propiedades) {
  const enviar = (evento: FormEvent): void => {
    evento.preventDefault();
    if (!enviando) {
      alEnviar();
    }
  };
  return (
    <form onSubmit={enviar}>
      {children}
      <AvisoError error={error} />
      <button type="submit" className="boton" aria-disabled={enviando}>
        {enviando ? textoEnviando : boton}
      </button>
      <span className="solo-lectores" aria-live="polite">
        {enviando ? textoEnviando : ""}
      </span>
    </form>
  );
}
