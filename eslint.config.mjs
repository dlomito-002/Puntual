// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * RNF-19: el dominio no depende de la infraestructura.
 * En packages/dominio solo se permiten imports relativos: ni paquetes npm,
 * ni módulos de Node, ni otros paquetes del monorepo.
 */
export const reglaCapaDominio = {
  files: ["packages/dominio/src/**/*.ts"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            regex: "^(?!\\.{1,2}/)",
            message:
              "RNF-19: packages/dominio solo puede importar módulos relativos propios (sin infraestructura).",
          },
        ],
      },
    ],
  },
};

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", "**/.turbo/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      globals: { process: "readonly", console: "readonly" },
    },
  },
  reglaCapaDominio,
);
