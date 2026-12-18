import type { ReactNode } from "react";

/** Mensaje que los lectores de pantalla anuncian al aparecer. */
export const Aviso = ({ tipo, children }: { tipo: "error" | "exito" | "info"; children: ReactNode }) => (
  <p className={`aviso aviso-${tipo}`} role={tipo === "error" ? "alert" : "status"}>
    {children}
  </p>
);

export const AvisoError = ({ error }: { error: Error | null }) => error && <Aviso tipo="error">{error.message}</Aviso>;
