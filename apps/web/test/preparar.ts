import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { CanalSimulado } from "./canal-simulado.js";

/** Lo que se espera a que aparezca algo. En la integración continua, con varias suites a la vez, 1 s no siempre llega. */
const ESPERA_MAXIMA_MS = 10_000;
configure({ asyncUtilTimeout: ESPERA_MAXIMA_MS });

/** capas.test.ts corre sin navegador. */
const hayPagina = typeof document !== "undefined";

beforeEach(() => {
  // jsdom no implementa matchMedia: sistema en claro.
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  // Tampoco EventSource.
  CanalSimulado.creados = [];
  vi.stubGlobal("EventSource", CanalSimulado);
});

afterEach(() => {
  // Primero se desmonta la app: un efecto pendiente aún puede usar lo simulado.
  if (hayPagina) {
    cleanup();
  }
  vi.unstubAllGlobals();
  if (!hayPagina) {
    return;
  }
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset["tema"];
});
