import { type ConfiguracionEmpresa, esquemaEmpresa } from "@carrousel/esquemas";
import { pedir } from "./cliente.js";

export const consultarEmpresa = (): Promise<ConfiguracionEmpresa> => pedir(esquemaEmpresa, "GET", "/empresa");

/** Lo que no se envía se queda como está. */
export const configurarEmpresa = (cambios: Partial<ConfiguracionEmpresa>): Promise<ConfiguracionEmpresa> =>
  pedir(esquemaEmpresa, "PATCH", "/empresa", cambios);
