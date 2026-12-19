import { MOTIVO_RECHAZO_MAXIMO } from "@carrousel/esquemas";
import { z } from "zod";
import { nombrePersona, textoDeUnaLinea, textoLibre } from "../autenticacion/esquemas.js";

const CODIGO_MAXIMO = 64;
const PUESTO_MAXIMO = 120;

export const esquemaSolicitarAlta = z.strictObject({
  codigoEmpresa: textoDeUnaLinea(CODIGO_MAXIMO),
  nombre: nombrePersona,
  /** «Especialista» o texto libre: la base de datos no los distingue. */
  puesto: textoDeUnaLinea(PUESTO_MAXIMO),
});

export const esquemaAprobar = z.strictObject({ centroCostoId: z.uuid(), puestoId: z.uuid().optional() });

export const esquemaRechazar = z.strictObject({
  motivo: textoLibre(1, MOTIVO_RECHAZO_MAXIMO),
});

export const esquemaIdAlta = z.uuid();

export type DatosAlta = z.infer<typeof esquemaSolicitarAlta>;
export type DatosAprobacion = z.infer<typeof esquemaAprobar>;
