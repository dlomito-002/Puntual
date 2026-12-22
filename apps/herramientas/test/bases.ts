import { randomUUID } from "node:crypto";
import { migrar } from "@carrousel/db";
import pg from "pg";
import { inject } from "vitest";

/** La misma conexión, a otra base de datos y, si se da, con otro usuario. */
export function direccion(url: string, base: string, usuario?: { readonly nombre: string; readonly clave: string }): string {
  const nueva = new URL(url);
  nueva.pathname = `/${base}`;
  if (usuario) {
    nueva.username = usuario.nombre;
    nueva.password = usuario.clave;
  }
  return nueva.toString();
}

export async function como<T>(url: string, accion: (cliente: pg.Client) => Promise<T>): Promise<T> {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    return await accion(cliente);
  } finally {
    await cliente.end();
  }
}

/** Una base de datos recién migrada, como la de un despliegue. Con `plantilla`, una copia de otra. */
export async function crearBase(plantilla?: string): Promise<string> {
  const base = `despliegue_${randomUUID().slice(0, 8)}`;
  await como(inject("urlBaseDatos"), (su) => su.query(`CREATE DATABASE ${base} TEMPLATE ${plantilla ?? "template0"}`));
  if (!plantilla) {
    await migrar(direccion(inject("urlBaseDatos"), base));
  }
  return base;
}
