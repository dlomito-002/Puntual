import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";
import { canalAbierto, canalesAbiertos } from "./canal-simulado.js";

const ALTA = {
  id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f1b10",
  email: "ana@ejemplo.test",
  nombre: "Ana López",
  puesto: "Jardinera",
  creadaEn: "2026-12-17T15:00:00.000Z",
};
const activo = () => simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
const admin = () =>
  simularApi({
    "GET /auth/estado": exito({ estado: "activo", rol: "admin" }),
    "GET /yo": exito({ ...PERFIL, rol: "admin" }),
    "GET /altas": exito([]),
  });
const inicio = () => screen.findByRole("heading", { level: 1, name: "Inicio" });

describe("RNF-14: la app se actualiza sola", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
  });
  const pasar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const ocultar = (oculta: boolean) =>
    act(() => {
      Object.defineProperty(document, "hidden", { value: oculta, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });

  it("B1: un marcaje propio desde otro dispositivo actualiza el resumen", async () => {
    const api = activo();
    abrir();
    await inicio();
    expect(canalAbierto().url).toBe("/api/avisos");
    canalAbierto().conectar();
    await pasar(1000);
    const antes = api.enviado("GET /jornadas/resumen").length;
    canalAbierto().avisar({ tema: "jornadas", propio: true });
    await waitFor(() => expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes + 1));
  });

  it("junta los avisos seguidos en una sola consulta, y los del equipo no piden el resumen propio", async () => {
    const api = activo();
    abrir();
    await inicio();
    await pasar(1000);
    const antes = api.enviado("GET /jornadas/resumen").length;
    canalAbierto().avisar({ tema: "jornadas", propio: false });
    await pasar(2000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes);
    for (let i = 0; i < 5; i += 1) {
      canalAbierto().avisar({ tema: "jornadas", propio: true });
    }
    await pasar(2000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes + 1);
  });

  it("C2: un alta nueva aparece en la bandeja sin recargar", async () => {
    const api = admin();
    abrir("/equipo/altas");
    await screen.findByRole("heading", { level: 1, name: "Altas pendientes" });
    await pasar(1000);
    api.responder({ "GET /altas": exito([ALTA]) });
    canalAbierto().avisar({ tema: "altas", propio: false });
    expect(await screen.findByText("Ana López")).toBeInTheDocument();
  });

  it("RN-02: si mueven o renombran un centro, vuelve a pedir todo lo que muestra", async () => {
    const api = activo();
    abrir();
    await inicio();
    await pasar(1000);
    const antes = [api.enviado("GET /jornadas/resumen").length, api.enviado("GET /yo").length];
    canalAbierto().avisar({ tema: "centros", propio: false });
    await waitFor(() =>
      expect([api.enviado("GET /jornadas/resumen").length, api.enviado("GET /yo").length]).toEqual(antes.map((n) => n + 1)),
    );
  });

  it("al conectar, también tras un corte, vuelve a mirar todo: pudo cambiar mientras no escuchaba", async () => {
    const api = activo();
    abrir();
    await inicio();
    await pasar(1000);
    const antes = api.enviado("GET /jornadas/resumen").length;
    canalAbierto().conectar();
    await pasar(1000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes + 1);
    canalAbierto().cortar();
    await pasar(1000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes + 1);
    canalAbierto().conectar();
    await pasar(1000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes + 2);
  });

  it("si el canal enmudece sin cerrarse, abre otro y vuelve a mirar todo", async () => {
    const api = activo();
    abrir();
    await inicio();
    const mudo = canalAbierto();
    mudo.conectar();
    await pasar(50_000);
    mudo.pulso();
    await pasar(50_000);
    expect(canalAbierto()).toBe(mudo);
    const antes = api.enviado("GET /jornadas/resumen").length;
    await pasar(30_000);
    expect(canalAbierto()).not.toBe(mudo);
    canalAbierto().conectar();
    await pasar(1000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes + 1);
  });

  it("si el servidor rechaza el canal, se actualiza de vez en cuando y sigue probando cada vez más espaciado", async () => {
    const api = activo();
    abrir();
    await inicio();
    await pasar(1000);
    const antes = api.enviado("GET /jornadas/resumen").length;
    canalAbierto().rechazar();
    await pasar(1000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes + 1);
    expect(canalesAbiertos()).toHaveLength(0);
    await pasar(5000);
    canalAbierto().rechazar();
    await pasar(6000);
    expect(canalesAbiertos()).toHaveLength(0);
    await pasar(5000);
    expect(canalesAbiertos()).toHaveLength(1);
  });

  it("RNF-03: si lo rechaza porque la sesión ya no vale, sale y deja de insistir", async () => {
    const api = activo();
    abrir();
    await inicio();
    api.responder({ "GET /auth/estado": estado("sin_sesion"), "GET /jornadas/resumen": fallo("SESION_INVALIDA") });
    canalAbierto().rechazar();
    expect(await screen.findByRole("heading", { level: 1, name: "Iniciar sesión" })).toBeInTheDocument();
    await pasar(120_000);
    expect(canalesAbiertos()).toHaveLength(0);
  });

  it("con la app en segundo plano no mantiene el canal, y lo recupera al volver", async () => {
    activo();
    abrir();
    await inicio();
    canalAbierto().conectar();
    await ocultar(true);
    await pasar(120_000);
    expect(canalesAbiertos()).toHaveLength(0);
    await ocultar(false);
    expect(canalesAbiertos()).toHaveLength(1);
  });

  it("sin sesión no abre ningún canal", async () => {
    simularApi({ "GET /auth/estado": estado("sin_sesion") });
    abrir();
    await screen.findByRole("heading", { level: 1, name: "Iniciar sesión" });
    expect(canalesAbiertos()).toHaveLength(0);
  });

  it("ignora un aviso que no conoce: la API puede ir por delante de la app", async () => {
    const api = activo();
    abrir();
    await inicio();
    await pasar(1000);
    const antes = api.enviado("GET /jornadas/resumen").length;
    canalAbierto().enviar('{"tema":"futuro","propio":true}');
    canalAbierto().enviar("no es json");
    await pasar(2000);
    expect(api.enviado("GET /jornadas/resumen")).toHaveLength(antes);
  });
});
