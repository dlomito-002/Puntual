import { z } from "zod";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pedir } from "../src/datos/cliente.js";

const esquema = z.object({ n: z.number() });
const responder = (respuesta: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(respuesta));

describe("Cliente de la API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("devuelve los datos validados, sin campos que la app no conoce", async () => {
    responder(() => Promise.resolve(Response.json({ ok: true, datos: { n: 1, nuevo: "x" } })));
    expect(await pedir(esquema, "GET", "/algo")).toEqual({ n: 1 });
  });

  it("RNF-11: conserva el código y el mensaje del servidor", async () => {
    responder(() => Promise.resolve(Response.json({ ok: false, error: { codigo: "SIN_PERMISO", mensaje: "No." } }, { status: 403 })));
    await expect(pedir(esquema, "GET", "/algo")).rejects.toMatchObject({ codigo: "SIN_PERMISO", message: "No." });
  });

  it("no espera para siempre a una conexión colgada", async () => {
    const reloj = new AbortController();
    const limite = vi.spyOn(AbortSignal, "timeout").mockReturnValue(reloj.signal);
    vi.stubGlobal("fetch", (_url: string, { signal }: RequestInit) =>
      new Promise((_bien, mal) => signal?.addEventListener("abort", () => mal(new Error("agotado")))),
    );
    const colgada = pedir(esquema, "GET", "/algo");
    reloj.abort();
    await expect(colgada).rejects.toMatchObject({ codigo: "SIN_CONEXION" });
    limite.mockRestore();
  });

  it.each([
    ["no hay red", () => Promise.reject(new TypeError("Failed to fetch")), "SIN_CONEXION"],
    ["responde un proxy con HTML", () => Promise.resolve(new Response("<html>", { status: 502 })), "SIN_CONEXION"],
    ["el envoltorio no es el acordado", () => Promise.resolve(Response.json({ n: 1 })), "ERROR_INTERNO"],
    ["los datos no cumplen el esquema", () => Promise.resolve(Response.json({ ok: true, datos: { n: "1" } })), "ERROR_INTERNO"],
  ])("da un error legible si %s", async (_caso, respuesta, codigo) => {
    responder(respuesta);
    const error = await pedir(esquema, "GET", "/algo").catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "ErrorServidor", codigo });
    expect((error as Error).message).not.toMatch(/fetch|JSON|expected/i);
  });
});
