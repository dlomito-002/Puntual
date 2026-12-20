import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { CanalSimulado } from "./canal-simulado.js";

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
