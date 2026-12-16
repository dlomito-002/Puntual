import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";

export const DIRECTORIO_MIGRACIONES = fileURLToPath(new URL("../migrations", import.meta.url));

/** RNF-12: aplica todas las migraciones versionadas pendientes. */
export async function migrar(urlBaseDatos: string): Promise<void> {
  if (!urlBaseDatos) {
    throw new Error("migrar: falta la URL de la base de datos");
  }
  await runner({
    databaseUrl: urlBaseDatos,
    dir: DIRECTORIO_MIGRACIONES,
    direction: "up",
    migrationsTable: "pgmigrations",
    singleTransaction: true,
    log: () => undefined,
  });
}
