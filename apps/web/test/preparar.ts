import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

/** capas.test.ts corre sin navegador. */
const hayPagina = typeof document !== "undefined";

beforeEach(() => {
  // jsdom no implementa matchMedia: sistema en claro.
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (!hayPagina) {
    return;
  }
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset["tema"];
});
