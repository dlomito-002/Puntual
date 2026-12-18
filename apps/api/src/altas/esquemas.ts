import { MOTIVO_RECHAZO_MAXIMO } from "@carrousel/esquemas";
import { z } from "zod";
import { nombrePersona, textoDeUnaLinea } from "../autenticacion/esquemas.js";

const CODIGO_MAXIMO = 64;
const PUESTO_MAXIMO = 120;

export const esquemaSolicitarAlta = z.strictObject({
  codigoEmpresa: textoDeUnaLinea(CODIGO_MAXIMO),
  nombre: nombrePersona,
  /** «Especialista» o texto libre: la base de datos no los distingue. */
  puesto: textoDeUnaLinea(PUESTO_MAXIMO),
});

export const esquemaAprobar = z.strictObject({ centroCostoId: z.uuid(), puestoId: z.uuid().optional() });

/** Admite saltos de línea, pero no el carácter nulo, que Postgres rechaza. */
export const esquemaRechazar = z.strictObject({
  motivo: z.string().trim().min(1).max(MOTIVO_RECHAZO_MAXIMO).refine((texto) => !texto.includes("\0")),
});

export const esquemaIdAlta = z.uuid();

export type DatosAlta = z.infer<typeof esquemaSolicitarAlta>;
export type DatosAprobacion = z.infer<typeof esquemaAprobar>;
