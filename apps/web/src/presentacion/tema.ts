import { createContext, useContext } from "react";
import type { Tema } from "../datos/tema.js";

export interface ControlTema {
  tema: Tema;
  elegir: (tema: Tema) => void;
}

export const ContextoTema = createContext<ControlTema | null>(null);

export function useTema(): ControlTema {
  const control = useContext(ContextoTema);
  if (!control) {
    throw new Error("useTema necesita <Proveedores>");
  }
  return control;
}

/** Lo que se ve ahora mismo, también con el tema automático. */
export const seVeOscuro = (tema: Tema): boolean =>
  tema === "oscuro" || (tema === "automatico" && window.matchMedia("(prefers-color-scheme: dark)").matches);
