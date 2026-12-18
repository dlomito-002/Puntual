import { type ReactNode, useId } from "react";

interface Propiedades {
  etiqueta: string;
  ayuda?: string | undefined;
  children: (enlace: { id: string; "aria-describedby": string | undefined }) => ReactNode;
}

/** Une un control con su etiqueta y su ayuda. */
export function ConEtiqueta({ etiqueta, ayuda, children }: Propiedades) {
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      {children({ id, "aria-describedby": ayuda ? idAyuda : undefined })}
      {ayuda && (
        <p className="ayuda" id={idAyuda}>
          {ayuda}
        </p>
      )}
    </div>
  );
}
