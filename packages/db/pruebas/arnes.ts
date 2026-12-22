import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { migrar } from "../src/migrar.js";
import { IMAGEN_POSTGRES } from "./imagen.js";

/**
 * Arnés de pruebas compartido (paquetes db y api): levanta un Postgres real
 * vacío, aplica las migraciones y crea un usuario de login miembro de
 * carrousel_app, igual que en un despliegue.
 */
export interface BaseDePruebas {
  /** Superusuario: solo para preparar datos de prueba. */
  urlBaseDatos: string;
  /** Usuario de login miembro de carrousel_app: como se conecta la API. */
  urlApp: string;
  /** El contenedor de Docker, para usar las herramientas de Postgres que lleva dentro. */
  contenedor: string;
  detener: () => Promise<void>;
}

const USUARIO_APP = "app_prueba";
const CLAVE_APP = "app_prueba_clave";

async function crearUsuarioApp(urlSuperusuario: string): Promise<void> {
  const cliente = new pg.Client({ connectionString: urlSuperusuario });
  await cliente.connect();
  try {
    await cliente.query(`CREATE ROLE ${USUARIO_APP} LOGIN PASSWORD '${CLAVE_APP}' IN ROLE carrousel_app`);
  } finally {
    await cliente.end();
  }
}

export async function levantarBaseDePruebas(): Promise<BaseDePruebas> {
  const contenedor: StartedPostgreSqlContainer = await new PostgreSqlContainer(IMAGEN_POSTGRES).start();
  const urlBaseDatos = contenedor.getConnectionUri();
  await migrar(urlBaseDatos);
  await crearUsuarioApp(urlBaseDatos);

  const urlApp = new URL(urlBaseDatos);
  urlApp.username = USUARIO_APP;
  urlApp.password = CLAVE_APP;

  return {
    urlBaseDatos,
    urlApp: urlApp.toString(),
    contenedor: contenedor.getId(),
    detener: async () => {
      await contenedor.stop();
    },
  };
}
