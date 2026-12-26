import { createHash } from "node:crypto";
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi, TOKEN } from "./apoyo.js";

const CLAVE_VERIFICADOR = "carrousel.google-verificador";
const VERIFICADOR = "v".repeat(43);
const url = (): string | null => screen.getByTestId("url").textContent;

/** Lo que Capacitor añade a la página dentro de la APK. */
function simularApk({ complementos = ["Enlaces"], nativePromise = vi.fn(() => Promise.resolve()) } = {}) {
  vi.stubGlobal("Capacitor", { nativePromise, isPluginAvailable: (nombre: string) => complementos.includes(nombre) });
  return nativePromise;
}

describe("RNF-08: entrar con Google desde la APK", () => {
  const conGoogle = { "GET /auth/estado": estado("sin_sesion"), "GET /auth/google/disponible": exito({ disponible: true }) };

  it("abre el navegador del teléfono con el reto de un verificador que no sale de la app", async () => {
    simularApi(conGoogle);
    const nativePromise = simularApk();
    const persona = abrir("/acceso");

    await persona.click(await screen.findByRole("button", { name: "Entrar con Google" }));

    await waitFor(() => expect(nativePromise).toHaveBeenCalledOnce());
    const verificador = localStorage.getItem(CLAVE_VERIFICADOR) ?? "";
    expect(verificador).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const reto = createHash("sha256").update(verificador).digest("base64url");
    expect(nativePromise).toHaveBeenCalledWith("Enlaces", "abrirEnNavegador", {
      url: `${location.origin}/api/auth/google?destino=app&reto=${reto}`,
    });
  });

  it("si el teléfono no puede abrirlo, lo dice", async () => {
    simularApi(conGoogle);
    simularApk({ nativePromise: vi.fn(() => Promise.reject(new Error("no browser"))) });
    const persona = abrir("/acceso");

    await persona.click(await screen.findByRole("button", { name: "Entrar con Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo entrar con Google. Inténtalo de nuevo.");
  });

  it("una APK que no sabe abrir el navegador no ofrece un botón que no funcionaría", async () => {
    const api = simularApi(conGoogle);
    simularApk({ complementos: [] });
    abrir("/acceso");

    await screen.findByRole("heading", { name: "Iniciar sesión" });
    await waitFor(() => expect(api.enviado("GET /auth/google/disponible")).toHaveLength(1));
    expect(screen.queryByText("Entrar con Google")).not.toBeInTheDocument();
  });
});

describe("RNF-08: volver de Google a la APK", () => {
  const conCodigo = `/acceso/app#codigo=${TOKEN}`;
  const RUTA_CANJE = "POST /auth/google/canje";

  it("canjea el código una sola vez, entra y no lo deja en la dirección", async () => {
    localStorage.setItem(CLAVE_VERIFICADOR, VERIFICADOR);
    const api = simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL), [RUTA_CANJE]: estado("activo") });
    simularApk();
    abrir(conCodigo);

    expect(await screen.findByText("Hola, Ana López.")).toBeInTheDocument();
    expect(url()).toBe("/");
    expect(api.enviado(RUTA_CANJE)).toEqual([{ codigo: TOKEN, verificador: VERIFICADOR }]);
    expect(localStorage.getItem(CLAVE_VERIFICADOR)).toBeNull();
  });

  it("no canjea un código que no pidió esta app: alguien podría meter a la persona en otra cuenta", async () => {
    const api = simularApi({ "GET /auth/estado": estado("sin_sesion") });
    simularApk();
    abrir(conCodigo);

    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo entrar con Google. Inténtalo de nuevo.");
    expect(api.enviado(RUTA_CANJE)).toEqual([]);
  });

  it("si el código caducó, vuelve al acceso y lo explica", async () => {
    localStorage.setItem(CLAVE_VERIFICADOR, VERIFICADOR);
    simularApi({ "GET /auth/estado": estado("sin_sesion"), [RUTA_CANJE]: fallo("ENLACE_INVALIDO") });
    simularApk();
    abrir(conCodigo);

    expect(await screen.findByRole("heading", { name: "Iniciar sesión" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo entrar con Google. Inténtalo de nuevo.");
    // Pudo ser un código inventado: el de verdad aún puede llegar.
    expect(localStorage.getItem(CLAVE_VERIFICADOR)).toBe(VERIFICADOR);
  });

  it("si se corta la red, deja reintentar con el mismo código", async () => {
    localStorage.setItem(CLAVE_VERIFICADOR, VERIFICADOR);
    const api = simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL), [RUTA_CANJE]: new Error("sin red") });
    simularApk();
    const persona = abrir(conCodigo);

    expect(await screen.findByRole("alert")).toHaveTextContent("No hay conexión con el servidor");
    api.responder({ [RUTA_CANJE]: estado("activo") });
    await persona.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("Hola, Ana López.")).toBeInTheDocument();
  });

  it("si la persona canceló en Google, lo dice", async () => {
    simularApi({ "GET /auth/estado": estado("sin_sesion") });
    simularApk();
    abrir("/acceso/app#error=GOOGLE_CANCELADO");

    expect(await screen.findByRole("alert")).toHaveTextContent("Cancelaste el acceso con Google.");
  });
});

describe("RNF-08: si la vuelta de Google se queda en el navegador", () => {
  const enlace = async (): Promise<string | null> =>
    (await screen.findByRole("link", { name: "Abrir Carrousel" })).getAttribute("href");
  const DESTINO = `#Intent;scheme=http;package=com.carrousel.app;S.browser_fallback_url=${encodeURIComponent(`${location.origin}/`)};end`;

  it("ofrece volver a la app, y solo a ella, sin gastar el código", async () => {
    const api = simularApi({ "GET /auth/estado": estado("sin_sesion") });
    abrir(`/acceso/app#codigo=${TOKEN}`);

    expect(await enlace()).toBe(`intent://${location.host}/acceso/app#codigo=${TOKEN}${DESTINO}`);
    expect(url()).toBe("/acceso/app");
    expect(api.enviado("POST /auth/google/canje")).toEqual([]);
  });

  it("lleva también el motivo de un fallo", async () => {
    simularApi({ "GET /auth/estado": estado("sin_sesion") });
    abrir("/acceso/app#error=GOOGLE_CANCELADO");

    expect(await enlace()).toBe(`intent://${location.host}/acceso/app#error=GOOGLE_CANCELADO${DESTINO}`);
  });

  it.each(["#codigo=x;component=otra.app/.Actividad", "#error=x;package=otra.app", ""])(
    "no deja colar en el enlace lo que no reconoce: %s",
    async (fragmento) => {
      simularApi({ "GET /auth/estado": estado("sin_sesion") });
      abrir(`/acceso/app${fragmento}`);

      expect(await enlace()).toBe(`intent://${location.host}/acceso/app#error=GOOGLE_FALLIDO${DESTINO}`);
    },
  );
});
