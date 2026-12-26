import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { publicarAsociacionApk } from "./asociacion-apk.js";

/** Para convivir con otros proyectos: `URL_API_LOCAL=http://127.0.0.1:3100 pnpm dev --port 5273`. */
const URL_API_LOCAL = process.env["URL_API_LOCAL"] ?? "http://127.0.0.1:3000";
const PREFIJO_API = "/api";
/** Con «localhost», Vite puede escuchar solo por IPv6, y `adb reverse` (la app Android en local) llega por IPv4. */
const SOLO_ESTA_MAQUINA = "127.0.0.1";
/** Con la máquina cargada, una prueba que rellena un formulario entero pasa de los 5 s de fábrica. */
const LIMITE_PRUEBA_MS = 60_000;

/** Solo en la versión compilada: en desarrollo, Vite inyecta scripts propios. */
const POLITICA_CONTENIDO = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "manifest-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

const politicaContenido = (): Plugin => ({
  name: "politica-contenido",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLITICA_CONTENIDO }, injectTo: "head-prepend" },
  ],
});

/** La API vive en el mismo origen que la web, bajo /api: así la cookie es de primera parte. */
const proxy = {
  [PREFIJO_API]: { target: URL_API_LOCAL, rewrite: (ruta: string) => ruta.slice(PREFIJO_API.length) },
};

export default defineConfig({
  plugins: [react(), politicaContenido(), publicarAsociacionApk(process.env["HUELLAS_APK"])],
  server: { host: SOLO_ESTA_MAQUINA, port: 5173, strictPort: true, proxy },
  preview: { host: SOLO_ESTA_MAQUINA, port: 5173, strictPort: true, proxy },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["test/preparar.ts"],
    testTimeout: LIMITE_PRUEBA_MS,
    // Otra zona que la de la empresa de las pruebas: usar la del teléfono por error debe notarse (RN-33).
    env: { TZ: "Europe/Madrid" },
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      // main.tsx solo monta la app en la página.
      exclude: ["src/main.tsx"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
