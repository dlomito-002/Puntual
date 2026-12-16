import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { TestProject } from "vitest/node";
import { migrar } from "../src/migrar.js";
import { IMAGEN_POSTGRES } from "./imagen.js";

declare module "vitest" {
  export interface ProvidedContext {
    urlBaseDatos: string;
  }
}

let contenedor: StartedPostgreSqlContainer | undefined;

/** Arnés: levanta un Postgres real (vacío), aplica las migraciones y comparte la URL. */
export async function setup(proyecto: TestProject): Promise<void> {
  contenedor = await new PostgreSqlContainer(IMAGEN_POSTGRES).start();
  const url = contenedor.getConnectionUri();
  await migrar(url);
  proyecto.provide("urlBaseDatos", url);
}

export async function teardown(): Promise<void> {
  await contenedor?.stop();
}
