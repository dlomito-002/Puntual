import type { ReactNode } from "react";
import { Marca } from "./Marca.js";
import { Titulo } from "./Titulo.js";

/** Pantallas fuera del menú: acceso, alta, enlaces de correo y bloqueo. */
export const PaginaSimple = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <main className="pagina-simple">
    <Marca />
    <Titulo>{titulo}</Titulo>
    {children}
  </main>
);
