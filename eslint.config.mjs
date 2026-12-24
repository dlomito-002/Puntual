// @ts-check
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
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

const importProhibido = (regex, message) => ({
  "no-restricted-imports": ["error", { patterns: [{ regex, message }] }],
});

/** RNF-19 en la app: presentación → datos → dominio, nunca al revés, y solo `datos` habla con la API. */
export const reglasCapasWeb = [
  {
    files: ["apps/web/src/datos/**/*.{ts,tsx}"],
    rules: importProhibido(
      "presentacion|^(react|react-dom|react-router|@tanstack/.*)(/|$)|^@carrousel/(api|db)",
      "RNF-19: la capa de datos no puede depender de la presentación ni del servidor.",
    ),
  },
  {
    files: ["apps/web/src/presentacion/**/*.{ts,tsx}"],
    rules: {
      ...importProhibido("^@carrousel/(api|db)|^zod", "RNF-19: la presentación pide los datos a la capa de datos."),
      "no-restricted-globals": ["error", { name: "fetch", message: "RNF-19: usa la capa de datos." }],
    },
  },
];

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "**/.turbo/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "apps/movil/android/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      globals: { process: "readonly", console: "readonly" },
    },
  },
  reglaCapaDominio,
  { files: ["apps/web/**/*.{ts,tsx}"], ...reactHooks.configs.flat.recommended },
  ...reglasCapasWeb,
);
