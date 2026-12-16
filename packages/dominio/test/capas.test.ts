import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const raizRepo = fileURLToPath(new URL("../../../", import.meta.url));
const archivoDominio = `${raizRepo}packages/dominio/src/__prueba_capas.ts`;

async function erroresDeImport(codigo: string): Promise<string[]> {
  const eslint = new ESLint({ cwd: raizRepo });
  const [resultado] = await eslint.lintText(codigo, { filePath: archivoDominio });
  return (resultado?.messages ?? [])
    .filter((m) => m.ruleId === "no-restricted-imports")
    .map((m) => m.message);
}

describe("RNF-19: el dominio no depende de la infraestructura", () => {
  it.each([
    ["un paquete npm", 'import pg from "pg";'],
    ["un módulo de Node", 'import { readFile } from "node:fs/promises";'],
    ["otro paquete del monorepo", 'import { x } from "@carrousel/db";'],
  ])("rechaza importar %s", async (_caso, codigo) => {
    const errores = await erroresDeImport(`${codigo}\nexport {};\n`);
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain("RNF-19");
  });

  it("permite imports relativos dentro del dominio", async () => {
    const errores = await erroresDeImport('import { y } from "./otro.js";\nexport { y };\n');
    expect(errores).toEqual([]);
  });
});
