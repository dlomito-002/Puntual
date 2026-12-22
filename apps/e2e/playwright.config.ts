import { defineConfig } from "@playwright/test";
import { urlWebPreparada } from "./arnes/entorno.js";
import { TELEFONO } from "./arnes/telefono.js";

const enCi = Boolean(process.env["CI"]);

export default defineConfig({
  testDir: "pruebas",
  globalSetup: "./arnes/preparar.ts",
  fullyParallel: true,
  forbidOnly: enCi,
  // Sin reintentos: una prueba que falla a veces es un fallo que hay que ver.
  retries: 0,
  workers: enCi ? 2 : 3,
  timeout: 60_000,
  // Por debajo de los 15 minutos del trabajo del CI: así aún da tiempo a guardar el informe.
  globalTimeout: enCi ? 10 * 60_000 : 0,
  expect: { timeout: 15_000 },
  reporter: enCi ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    // Esta configuración se carga en cada proceso. En el principal todavía no hay dirección,
    // pero solo la usan los de las pruebas, que se lanzan después de la preparación y ya la heredan.
    ...urlWebPreparada(),
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "movil", use: TELEFONO }],
});
