import { esquemaParqueEmpresa, esquemaParquesEmpresa, type ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { pedir } from "./cliente.js";

const RUTA = "/empresa/parques";

/** C6. El centro es el principal; sin dirección, no se envía. */
export interface DatosParque {
  codigo: string;
  nombre: string;
  direccion?: string;
  latitud: number;
  longitud: number;
  radioMetros: number;
  centroCostoId: string;
}

/** Una dirección vacía borra la que había. */
export interface CambiosParque extends Partial<DatosParque> {
  activo?: boolean;
}

/** C6: todos los de la empresa, también los desactivados. */
export const consultarParquesEmpresa = (): Promise<ParqueDeLaEmpresa[]> => pedir(esquemaParquesEmpresa, "GET", RUTA);

export const crearParque = (datos: DatosParque): Promise<ParqueDeLaEmpresa> =>
  pedir(esquemaParqueEmpresa, "POST", RUTA, datos);

/** Lo que no se envía se queda como está. */
export const editarParque = (id: string, cambios: CambiosParque): Promise<ParqueDeLaEmpresa> =>
  pedir(esquemaParqueEmpresa, "PATCH", `${RUTA}/${id}`, cambios);

/** Habilita o deshabilita un centro adicional. El principal no se desactiva. */
export const cambiarCentroDelParque = (id: string, centroId: string, activo: boolean): Promise<ParqueDeLaEmpresa> =>
  pedir(esquemaParqueEmpresa, "PUT", `${RUTA}/${id}/centros/${centroId}`, { activo });
