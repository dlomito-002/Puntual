import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Logger } from "@nestjs/common";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SecretosOidc } from "../src/google/proveedor.js";
import { ProveedorGoogleOidc } from "../src/google/proveedor-oidc.js";

const CONFIGURACION = {
  clienteId: "cliente-prueba",
  secreto: "secreto-prueba",
  urlRetorno: "https://api.carrousel.test/auth/google/retorno",
};
const PERSONA = { sub: "1234", email: "Ana@Gmail.com", email_verified: true, name: " Ana Pérez " };

/** Emisor OIDC mínimo: metadatos, claves y canje de código con un id_token firmado. */
class EmisorFalso {
  peticion = new URLSearchParams();
  datos: Record<string, unknown> = {};
  private servidor: Server | undefined;
  url = "";

  async abrir(): Promise<void> {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
    this.servidor = createServer((peticion, respuesta) => {
      const responder = (cuerpo: unknown) => {
        respuesta.setHeader("content-type", "application/json");
        respuesta.end(JSON.stringify(cuerpo));
      };
      if (peticion.url === "/.well-known/openid-configuration") {
        responder({
          issuer: this.url,
          authorization_endpoint: `${this.url}/autorizar`,
          token_endpoint: `${this.url}/token`,
          jwks_uri: `${this.url}/claves`,
        });
      } else if (peticion.url === "/claves") {
        responder({ keys: [jwk] });
      } else {
        let cuerpo = "";
        peticion.on("data", (trozo: Buffer) => (cuerpo += trozo.toString()));
        peticion.on("end", () => {
          this.peticion = new URLSearchParams(cuerpo);
          void new SignJWT({ iss: this.url, aud: CONFIGURACION.clienteId, ...this.datos })
            .setProtectedHeader({ alg: "RS256", kid: "k1" })
            .setIssuedAt()
            .setExpirationTime("5m")
            .sign(privateKey)
            .then((id_token) => responder({ access_token: "a", token_type: "Bearer", id_token }));
        });
      }
    });
    await new Promise<void>((resolver) => this.servidor?.listen(0, "127.0.0.1", resolver));
    this.url = `http://127.0.0.1:${(this.servidor.address() as AddressInfo).port}`;
  }

  cerrar(): void {
    this.servidor?.closeAllConnections();
    this.servidor?.close();
  }
}

describe("Cliente OIDC de Google (RNF-08)", () => {
  const emisor = new EmisorFalso();
  let proveedor: ProveedorGoogleOidc;

  beforeAll(async () => {
    await emisor.abrir();
    proveedor = new ProveedorGoogleOidc(CONFIGURACION, emisor.url);
  });
  afterAll(() => emisor.cerrar());
  afterEach(() => vi.restoreAllMocks());

  /** Recorre el acceso completo con los datos que "Google" pone en el id_token. */
  async function entrar(datos: Record<string, unknown>, cambios: Partial<SecretosOidc> = {}, retorno?: URLSearchParams) {
    const { secretos } = await proveedor.empezar();
    emisor.datos = { nonce: secretos.nonce, ...datos };
    const parametros = retorno ?? new URLSearchParams({ code: "codigo" });
    parametros.set("state", secretos.estado);
    return proveedor.terminar(parametros, { ...secretos, ...cambios });
  }

  it("RNF-08: pide el código con PKCE S256, state y nonce, sin exponer el verificador", async () => {
    const { url, secretos } = await proveedor.empezar();
    const consulta = new URL(url).searchParams;
    expect(Object.fromEntries(consulta)).toMatchObject({
      response_type: "code",
      client_id: CONFIGURACION.clienteId,
      redirect_uri: CONFIGURACION.urlRetorno,
      code_challenge_method: "S256",
      state: secretos.estado,
      nonce: secretos.nonce,
      scope: "openid email profile",
    });
    expect(consulta.get("code_challenge")).toHaveLength(43);
    expect(url).not.toContain(secretos.verificador);
    expect(url).not.toContain(CONFIGURACION.secreto);
  });

  it("A1: devuelve la identidad con el correo normalizado y canjea con el verificador", async () => {
    expect(await entrar(PERSONA)).toEqual({
      sujeto: "1234",
      email: "ana@gmail.com",
      nombre: "Ana Pérez",
      autoritativo: true,
    });
    expect(emisor.peticion.get("redirect_uri")).toBe(CONFIGURACION.urlRetorno);
    expect(emisor.peticion.get("code_verifier")).toHaveLength(43);
  });

  it("RNF-08: un correo externo no es autoritativo; uno de Workspace sí", async () => {
    const externo = { ...PERSONA, email: "ana@empresa.test" };
    expect(await entrar(externo)).toMatchObject({ autoritativo: false });
    expect(await entrar({ ...externo, hd: "empresa.test" })).toMatchObject({ autoritativo: true });
  });

  it("A2: sin nombre usa la parte local del correo, y recorta los nombres largos", async () => {
    expect(await entrar({ ...PERSONA, name: undefined })).toMatchObject({ nombre: "ana" });
    expect((await entrar({ ...PERSONA, name: "x".repeat(500) })).nombre).toHaveLength(160);
  });

  it("RNF-08: rechaza un correo sin verificar", async () => {
    await expect(entrar({ ...PERSONA, email_verified: false })).rejects.toMatchObject({
      motivo: "GOOGLE_CORREO_NO_VERIFICADO",
    });
  });

  it("A1: distingue que la persona canceló", async () => {
    await expect(entrar(PERSONA, {}, new URLSearchParams({ error: "access_denied" }))).rejects.toMatchObject({
      motivo: "GOOGLE_CANCELADO",
    });
  });

  it.each<[string, Record<string, unknown>, Partial<SecretosOidc>]>([
    ["el state no es el de este navegador", {}, { estado: "otro" }],
    ["el nonce no coincide", { nonce: "otro" }, {}],
    ["el token es para otro cliente", { aud: "otro-cliente" }, {}],
    ["el token es de otro emisor", { iss: "https://otro.test" }, {}],
    ["falta el correo", { email: undefined }, {}],
    ["el correo no es válido", { email: "no-es-correo" }, {}],
  ])("RNF-08: falla si %s", async (_caso, datos, cambios) => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    await expect(entrar({ ...PERSONA, ...datos }, cambios)).rejects.toMatchObject({ motivo: "GOOGLE_FALLIDO" });
  });

  it("A1: si Google no responde falla, y lo reintenta en la siguiente petición", async () => {
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const tardio = new EmisorFalso();
    await tardio.abrir();
    const { url } = tardio;
    const peticiones = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("sin red"));
    const otro = new ProveedorGoogleOidc(CONFIGURACION, url);
    await expect(otro.empezar()).rejects.toMatchObject({ motivo: "GOOGLE_FALLIDO" });
    await expect(otro.empezar()).resolves.toMatchObject({ url: expect.stringContaining(url) });
    expect(peticiones).toHaveBeenCalledTimes(2);
    tardio.cerrar();
  });
});
