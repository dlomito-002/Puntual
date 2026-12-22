import type { TestProject } from "vitest/node";
import { levantarBaseDePruebas, type BaseDePruebas } from "../pruebas/arnes.js";

declare module "vitest" {
  export interface ProvidedContext {
    /** Superusuario: solo para preparar datos de prueba. */
    urlBaseDatos: string;
    /** Usuario de login miembro de carrousel_app: como se conecta la API. */
    urlApp: string;
    /** El contenedor de Docker de la base de datos. */
    contenedor: string;
  }
}

let base: BaseDePruebas | undefined;

export async function setup(proyecto: TestProject): Promise<void> {
  base = await levantarBaseDePruebas();
  proyecto.provide("urlBaseDatos", base.urlBaseDatos);
  proyecto.provide("urlApp", base.urlApp);
  proyecto.provide("contenedor", base.contenedor);
}

export async function teardown(): Promise<void> {
  await base?.detener();
}
