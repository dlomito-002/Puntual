import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Cargando, FalloDeCarga } from "./Cargando.js";

type Consultas = readonly UseQueryResult<unknown>[];
type Datos<C extends Consultas> = { [I in keyof C]: C[I] extends UseQueryResult<infer D> ? D : never };

interface Propiedades<C extends Consultas> {
  consultas: C;
  children: (...datos: Datos<C>) => ReactNode;
}

/** Espera a varias consultas. Si una falla sin datos previos, ofrece repetir las que falten. */
export function ConDatos<const C extends Consultas>({ consultas, children }: Propiedades<C>) {
  const sinDatos = consultas.filter(({ data }) => data === undefined);
  const fallida = sinDatos.find(({ isError }) => isError);
  if (fallida?.error) {
    return <FalloDeCarga error={fallida.error} reintentar={() => sinDatos.forEach((consulta) => void consulta.refetch())} />;
  }
  if (sinDatos.length > 0) {
    return <Cargando />;
  }
  return children(...(consultas.map(({ data }) => data) as Datos<C>));
}
