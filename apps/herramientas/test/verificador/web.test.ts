import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { revisarWeb } from "../../src/verificador/web.js";

const PAGINA = '<!doctype html><html lang="es"><body><div id="raiz"></div></body></html>';
const CABECERAS = {
  "content-type": "text/html; charset=utf-8",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy": "frame-ancestors 'none'",
};
type Respuesta = readonly [estado: number, cabeceras: Record<string, string>, cuerpo: string];
type Contestar = Respuesta | ((origen: string | undefined) => Respuesta);
const json = (estado: number, cuerpo: unknown): Respuesta => [estado, { "content-type": "application/json" }, JSON.stringify(cuerpo)];
const error = (estado: number, codigo: string) => json(estado, { ok: false, error: { codigo, mensaje: "…" } });

const CERRADA = json(200, { ok: true, datos: { cerrada: true } });

/** Lo que contesta un despliegue bien hecho. */
const BIEN: Readonly<Record<string, Contestar>> = {
  "GET /": [200, CABECERAS, PAGINA],
  "GET /invitacion": [200, CABECERAS, PAGINA],
  "GET /restablecer-contrasena": [200, CABECERAS, PAGINA],
  "GET /confirmar-correo": [200, CABECERAS, PAGINA],
  "GET /acceso/app": [200, CABECERAS, PAGINA],
  "GET /.well-known/assetlinks.json": json(200, [{ relation: [], target: { package_name: "com.carrousel.app" } }]),
  "GET /api/salud": json(200, { ok: true, datos: { estado: "ok" } }),
  "GET /api/yo": error(401, "SIN_SESION"),
  "POST /api/auth/logout": (origen) => (origen?.startsWith("http://127.0.0.1:") ? CERRADA : error(403, "ORIGEN_NO_PERMITIDO")),
};

describe("Revisar la app publicada", () => {
  let servidor: Server | undefined;
  let recibidas: { que: string; origen: string | undefined }[] = [];
  afterEach(async () => {
    await new Promise((fin) => (servidor ? servidor.close(fin) : fin(undefined)));
    servidor = undefined;
    recibidas = [];
  });

  async function publicar(cambios: Record<string, Contestar> = {}): Promise<string> {
    const respuestas: Record<string, Contestar> = { ...BIEN, ...cambios };
    servidor = createServer((peticion: IncomingMessage, respuesta: ServerResponse) => {
      const que = `${peticion.method} ${peticion.url}`;
      recibidas = [...recibidas, { que, origen: peticion.headers.origin }];
      const contestar = respuestas[que] ?? ([404, {}, ""] as const);
      const [estado, cabeceras, cuerpo] = typeof contestar === "function" ? contestar(peticion.headers.origin) : contestar;
      respuesta.writeHead(estado, cabeceras).end(cuerpo);
    });
    await new Promise<void>((listo) => servidor?.listen(0, "127.0.0.1", listo));
    return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  }

  it("un despliegue bien hecho no da problemas", async () => {
    const url = await publicar();
    expect(await revisarWeb(url)).toEqual([]);
    // Lo único que no es una lectura es cerrar una sesión que no hay, desde la propia web y desde otro sitio.
    const cerrar = "POST /api/auth/logout";
    expect(recibidas.map(({ que }) => que)).toEqual([...Object.keys(BIEN), cerrar]);
    expect(recibidas.filter(({ que }) => que === cerrar).map(({ origen }) => origen)).toEqual([url, "https://otro-sitio.invalid"]);
  });

  it("nota las cabeceras que faltan, y en qué páginas", async () => {
    const url = await publicar({ "GET /": [200, {}, PAGINA], "GET /confirmar-correo": [200, { ...CABECERAS, "x-content-type-options": "" }, PAGINA] });
    expect(await revisarWeb(url)).toEqual([
      "Falta la cabecera Referrer-Policy: no-referrer en /.",
      "Falta la cabecera X-Content-Type-Options: nosniff en /, /confirmar-correo.",
      "Falta la cabecera Content-Security-Policy: frame-ancestors 'none' en /.",
    ]);
  });

  it.each([
    ["referrer-policy", "no-referrer-when-downgrade", false],
    ["referrer-policy", "no-referrer, unsafe-url", false],
    ["referrer-policy", "strict-origin, No-Referrer", true],
    ["x-content-type-options", "NoSniff, nosniff", true],
    ["content-security-policy", "default-src 'self'", false],
    ["content-security-policy", "frame-ancestors 'none' https://otro.test", false],
    ["content-security-policy", "default-src 'self';  Frame-Ancestors  'none'; img-src 'self'", true],
  ])("lee la cabecera como un navegador: %s: %s", async (cabecera, valor, vale) => {
    const url = await publicar({ "GET /": [200, { ...CABECERAS, [cabecera]: valor }, PAGINA] });
    expect(await revisarWeb(url)).toHaveLength(vale ? 0 : 1);
  });

  it("nota que las rutas de la app no devuelven la página: los enlaces de los correos no abrirían", async () => {
    // Algunos servidores dan la página de la app, pero con un 404.
    const url = await publicar({ "GET /restablecer-contrasena": [404, { "content-type": "text/html" }, "<h1>404</h1>"], "GET /invitacion": [404, CABECERAS, PAGINA] });
    expect(await revisarWeb(url)).toEqual(["/invitacion no devuelve la app (respondió 404).", "/restablecer-contrasena no devuelve la app (respondió 404)."]);
  });

  it.each<[string, Respuesta, number]>([
    ["no se publica y el servidor da un 404", [404, {}, ""], 0],
    ["no se publica y el servidor da la página de la app", [200, CABECERAS, PAGINA], 0],
    ["redirige: Android no lo sigue", [301, { location: "/otra" }, ""], 1],
    ["el servidor no lo deja leer", [403, {}, ""], 1],
    ["no va como JSON", [200, { "content-type": "text/plain" }, '[{"target":{"package_name":"com.carrousel.app"}}]'], 1],
    ["nombra otra app", json(200, [{ target: { package_name: "com.otra.app" } }]), 1],
  ])("RNF-08: assetlinks.json: %s", async (_caso, respuesta, problemas) => {
    const encontrados = await revisarWeb(await publicar({ "GET /.well-known/assetlinks.json": respuesta }));
    expect(encontrados.filter((problema) => problema.includes("assetlinks.json"))).toHaveLength(problemas);
    expect(encontrados).toHaveLength(problemas);
  });

  it("nota que en la dirección hay otra página", async () => {
    const url = await publicar({ "GET /": [200, CABECERAS, "<h1>Welcome to nginx!</h1>"] });
    expect(await revisarWeb(url)).toEqual(["/ no devuelve la app (respondió 200)."]);
  });

  it("nota que redirige a otro sitio, sin seguirlo", async () => {
    const url = await publicar({ "GET /": [302, { location: "/invitacion" }, ""] });
    expect(await revisarWeb(url)).toEqual(["/ no devuelve la app (respondió 302)."]);
  });

  it("si la API no responde detrás de /api, lo dice una vez, además de lo que falle en la web", async () => {
    const url = await publicar({ "GET /": [404, {}, ""], "GET /api/salud": [502, { "content-type": "text/html" }, "Bad gateway"] });
    expect(await revisarWeb(url)).toEqual(["/ no devuelve la app (respondió 404).", "La API no responde en /api/salud (respondió 502)."]);
    expect(recibidas.map(({ que }) => que)).not.toContain("GET /api/yo");
  });

  it("si /api lo atiende la propia web, no lo da por bueno", async () => {
    const url = await publicar({ "GET /api/salud": [200, CABECERAS, PAGINA] });
    expect(await revisarWeb(url)).toEqual(["La API no responde en /api/salud (respondió 200)."]);
  });

  it.each([
    [200, json(200, { ok: true, datos: {} })],
    // Pide otra cosa, y no la API: una contraseña del proxy, por ejemplo.
    [401, [401, { "www-authenticate": "Basic" }, ""] as const],
  ])("RP-01: nota que una ruta privada no pide la sesión (respondió %i)", async (estado, respuesta) => {
    const url = await publicar({ "GET /api/yo": respuesta });
    expect(await revisarWeb(url)).toEqual([`/api/yo debería pedir la sesión (401 SIN_SESION) y respondió ${estado}.`]);
  });

  it("nota que falta el origen de la web en ORIGENES_PERMITIDOS", async () => {
    const url = await publicar({ "POST /api/auth/logout": error(403, "ORIGEN_NO_PERMITIDO") });
    expect(await revisarWeb(url)).toEqual([`La API rechaza lo que se envía desde ${url}: añádelo a ORIGENES_PERMITIDOS.`]);
  });

  it("nota que el proxy se come la cabecera Origin: cualquier sitio podría escribir", async () => {
    const url = await publicar({ "POST /api/auth/logout": CERRADA });
    expect(await revisarWeb(url)).toEqual(["La API acepta escrituras desde otro sitio: el proxy tiene que pasarle la cabecera Origin tal como llega."]);
  });

  it("nota otro fallo al escribir", async () => {
    const url = await publicar({ "POST /api/auth/logout": [405, {}, ""] });
    expect(await revisarWeb(url)).toEqual(["La API no acepta escrituras: POST /api/auth/logout respondió 405."]);
  });

  it.each(["127.0.0.1", "localhost"])("si en %s no contesta nadie, lo dice y no sigue", async (maquina) => {
    const { port } = new URL(await publicar());
    await new Promise((fin) => servidor?.close(fin));
    servidor = undefined;
    const problemas = await revisarWeb(`http://${maquina}:${port}`);
    expect(problemas).toEqual([expect.stringMatching(/^No se pudo abrir http:\/\/.*\/: .*ECONNREFUSED/)]);
  });

  it("fuera de la máquina local exige https, sin llegar a llamar", async () => {
    const llamar = async (): Promise<Response> => {
      throw new Error("no debía llamar");
    };
    expect(await revisarWeb("http://carrousel.ejemplo.test", llamar)).toEqual([
      "http://carrousel.ejemplo.test no usa https: ni la sesión ni la ubicación funcionan sin él.",
    ]);
  });
});
