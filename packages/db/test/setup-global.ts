import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { migrar } from "../src/migrar.js";
import { IMAGEN_POSTGRES } from "./imagen.js";

declare module "vitest" {
  export interface ProvidedContext {
    /** Superusuario: solo para preparar datos de prueba. */
    urlBaseDatos: string;
    /** Usuario de login miembro de carrousel_app: como se conecta la API. */
    urlApp: string;
  }
}

const USUARIO_APP = "app_prueba";
const CLAVE_APP = "app_prueba_clave";

let contenedor: StartedPostgreSqlContainer | undefined;

async function crearUsuarioApp(urlSuperusuario: string): Promise<void> {
  const cliente = new pg.Client({ connectionString: urlSuperusuario });
  await cliente.connect();
  try {
    await cliente.query(`CREATE ROLE ${USUARIO_APP} LOGIN PASSWORD '${CLAVE_APP}' IN ROLE carrousel_app`);
  } finally {
    await cliente.end();
  }
}

/** Arnés: levanta un Postgres real (vacío), aplica las migraciones y comparte las URL. */
export async function setup(proyecto: TestProject): Promise<void> {
  contenedor = await new PostgreSqlContainer(IMAGEN_POSTGRES).start();
  const url = contenedor.getConnectionUri();
  await migrar(url);
  await crearUsuarioApp(url);

  const urlApp = new URL(url);
  urlApp.username = USUARIO_APP;
  urlApp.password = CLAVE_APP;

  proyecto.provide("urlBaseDatos", url);
  proyecto.provide("urlApp", urlApp.toString());
}

export async function teardown(): Promise<void> {
  await contenedor?.stop();
}
