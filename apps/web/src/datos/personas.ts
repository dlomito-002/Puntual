import { esquemaPersona, esquemaPersonas, type Persona, type Rol } from "@carrousel/esquemas";
import { pedir } from "./cliente.js";

export interface CambiosPersona {
  rol?: Rol;
  centroCostoId?: string;
  activo?: boolean;
}

export const consultarPersonas = (): Promise<Persona[]> => pedir(esquemaPersonas, "GET", "/personas");

/** Lo que no se envía se queda como está. */
export const cambiarPersona = (id: string, cambios: CambiosPersona): Promise<Persona> =>
  pedir(esquemaPersona, "PATCH", `/personas/${id}`, cambios);
