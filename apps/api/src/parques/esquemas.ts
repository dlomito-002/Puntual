import {
  CODIGO_PARQUE_MAXIMO,
  DIRECCION_PARQUE_MAXIMA,
  NOMBRE_PARQUE_MAXIMO,
  RADIO_MAXIMO_M,
  RADIO_MINIMO_M,
} from "@carrousel/esquemas";
import { z } from "zod";
import { textoDeUnaLinea } from "../autenticacion/esquemas.js";

export const esquemaIdParque = z.uuid();
export const esquemaIdCentro = z.uuid();

const datos = {
  codigo: textoDeUnaLinea(CODIGO_PARQUE_MAXIMO),
  nombre: textoDeUnaLinea(NOMBRE_PARQUE_MAXIMO),
  /** Vacía, sin dirección. */
  direccion: z.string().trim().max(DIRECCION_PARQUE_MAXIMA).regex(/^\P{Cc}*$/u),
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  radioMetros: z.int().min(RADIO_MINIMO_M).max(RADIO_MAXIMO_M),
  centroCostoId: z.uuid(),
};

/** C6. El centro es el principal; el radio lo propone la app (RADIO_POR_DEFECTO_M). */
export const esquemaCrearParque = z.strictObject({ ...datos, direccion: datos.direccion.optional() });

/** Lo que no se envía se queda como está. */
export const esquemaEditarParque = z.strictObject({
  codigo: datos.codigo.optional(),
  nombre: datos.nombre.optional(),
  direccion: datos.direccion.optional(),
  latitud: datos.latitud.optional(),
  longitud: datos.longitud.optional(),
  radioMetros: datos.radioMetros.optional(),
  centroCostoId: datos.centroCostoId.optional(),
  activo: z.boolean().optional(),
});

export const esquemaCentroDelParque = z.strictObject({ activo: z.boolean() });

export type DatosParque = z.infer<typeof esquemaCrearParque>;
export type CambiosParque = z.infer<typeof esquemaEditarParque>;
