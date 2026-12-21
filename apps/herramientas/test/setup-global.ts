import { levantarBaseDePruebas, type BaseDePruebas } from "@carrousel/db/pruebas";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    urlBaseDatos: string;
    urlApp: string;
  }
}

let base: BaseDePruebas | undefined;

export async function setup(proyecto: TestProject): Promise<void> {
  base = await levantarBaseDePruebas();
  proyecto.provide("urlBaseDatos", base.urlBaseDatos);
  proyecto.provide("urlApp", base.urlApp);
}

export async function teardown(): Promise<void> {
  await base?.detener();
}
