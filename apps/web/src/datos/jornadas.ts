import {
  esquemaJornada,
  esquemaParques,
  esquemaResumen,
  type Jornada,
  type Parque,
  type Resumen,
} from "@carrousel/esquemas";
import { pedir } from "./cliente.js";
import type { Posicion } from "./ubicacion.js";

export const consultarResumen = (): Promise<Resumen> => pedir(esquemaResumen, "GET", "/jornadas/resumen");

export const consultarParques = (): Promise<Parque[]> => pedir(esquemaParques, "GET", "/parques");

export const marcarEntrada = (parqueId: string, posicion: Posicion): Promise<Jornada> =>
  pedir(esquemaJornada, "POST", "/jornadas/entrada", { parqueId, ...posicion });

export const marcarSalida = (posicion: Posicion): Promise<Jornada> =>
  pedir(esquemaJornada, "POST", "/jornadas/salida", { ...posicion });
