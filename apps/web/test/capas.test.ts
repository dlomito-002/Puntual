// @vitest-environment node
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const raizRepo = fileURLToPath(new URL("../../../", import.meta.url));

async function errores(capa: "datos" | "presentacion", codigo: string): Promise<string[]> {
  const eslint = new ESLint({ cwd: raizRepo });
  const [resultado] = await eslint.lintText(`${codigo}\nexport {};\n`, { filePath: `${raizRepo}apps/web/src/${capa}/__prueba.ts` });
  return (resultado?.messages ?? []).map((m) => m.message).filter((m) => m.includes("RNF-19"));
}

describe("RNF-19: capas de la app", () => {
  it.each([
    ["datos", 'import "react";'],
    ["datos", 'import "@tanstack/react-query";'],
    ["datos", 'import "../presentacion/App.js";'],
    ["datos", 'import "@carrousel/db";'],
    ["presentacion", 'import "@carrousel/api";'],
    ["presentacion", 'import "zod";'],
    ["presentacion", 'void fetch("/api/yo");'],
  ] as const)("en %s rechaza: %s", async (capa, codigo) => {
    expect(await errores(capa, codigo)).toHaveLength(1);
  });

  it("permite que la presentación use datos y dominio", async () => {
    expect(await errores("presentacion", 'import "../datos/acceso.js";\nimport "react";\nimport "@carrousel/dominio";')).toEqual([]);
  });
});
