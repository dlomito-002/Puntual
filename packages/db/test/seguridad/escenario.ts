import type pg from "pg";
import { crearCentro, crearEmpresa, crearParque, crearPerfil, crearPuesto, insertar } from "../apoyo.js";

/**
 * Empresa A:
 *   raiz ── norte ── norte1     (parque pqNorte1: principal norte1 + habilitado "extra")
 *        ├─ sur                 (parque pqSur)
 *        └─ extra
 *   Perfiles: adminRaiz (raiz), adminNorte (norte), empNorte (norte, con gente debajo), empNorte1 (norte1), empSur (sur),
 *             empExtra (extra: CECO adicional de pqNorte1)
 *
 * Empresa B: raizB, adminB, pqB.
 */
export interface Escenario {
  a: {
    empresa: string;
    puesto: string;
    centros: { raiz: string; norte: string; norte1: string; sur: string; extra: string };
    perfiles: {
      adminRaiz: string;
      adminNorte: string;
      empNorte: string;
      empNorte1: string;
      empSur: string;
      empExtra: string;
    };
    parques: { pqNorte1: string; pqSur: string };
  };
  b: { empresa: string; puesto: string; raiz: string; adminB: string; pqB: string };
}

/** Habilita un CECO adicional (el principal lo habilita el sistema al crear el parque, RN-06). */
async function habilitar(c: pg.Client, empresa: string, parque: string, centro: string) {
  await insertar(
    c,
    "parque_centro",
    { empresa_id: empresa, parque_id: parque, centro_costo_id: centro },
    "parque_id",
  );
}

export async function crearEscenario(c: pg.Client): Promise<Escenario> {
  const empresaA = (await crearEmpresa(c)).id;
  const raiz = (await crearCentro(c, empresaA)).id;
  const norte = (await crearCentro(c, empresaA, raiz)).id;
  const norte1 = (await crearCentro(c, empresaA, norte)).id;
  const sur = (await crearCentro(c, empresaA, raiz)).id;
  const extra = (await crearCentro(c, empresaA, raiz)).id;

  const pqNorte1 = (await crearParque(c, empresaA, norte1)).id;
  const pqSur = (await crearParque(c, empresaA, sur)).id;
  await habilitar(c, empresaA, pqNorte1, extra);

  const empresaB = (await crearEmpresa(c)).id;
  const raizB = (await crearCentro(c, empresaB)).id;
  const pqB = (await crearParque(c, empresaB, raizB)).id;

  return {
    a: {
      empresa: empresaA,
      puesto: (await crearPuesto(c, empresaA)).id,
      centros: { raiz, norte, norte1, sur, extra },
      perfiles: {
        adminRaiz: (await crearPerfil(c, empresaA, raiz, { rol: "admin" })).id,
        adminNorte: (await crearPerfil(c, empresaA, norte, { rol: "admin" })).id,
        empNorte: (await crearPerfil(c, empresaA, norte)).id,
        empNorte1: (await crearPerfil(c, empresaA, norte1)).id,
        empSur: (await crearPerfil(c, empresaA, sur)).id,
        empExtra: (await crearPerfil(c, empresaA, extra)).id,
      },
      parques: { pqNorte1, pqSur },
    },
    b: {
      empresa: empresaB,
      puesto: (await crearPuesto(c, empresaB)).id,
      raiz: raizB,
      adminB: (await crearPerfil(c, empresaB, raizB, { rol: "admin" })).id,
      pqB,
    },
  };
}

/** Consulta de ids por tabla (parque_centro no tiene id propio: se usa el parque). */
export const CONSULTA_IDS = {
  empresa: "SELECT id FROM empresa",
  centro_costo: "SELECT id FROM centro_costo",
  puesto: "SELECT id FROM puesto",
  perfil: "SELECT id FROM perfil",
  parque: "SELECT id FROM parque",
  parque_centro: "SELECT DISTINCT parque_id AS id FROM parque_centro",
} as const;

export const ordenar = (ids: string[]): string[] => [...ids].sort();
