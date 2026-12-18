import { googleEsAutoridadDelCorreo, normalizarEmail } from "@carrousel/dominio";
import { Logger } from "@nestjs/common";
import * as oidc from "openid-client";
import { z } from "zod";
import type { ConfiguracionGoogle } from "../configuracion/configuracion.js";
import { ErrorGoogle, type IdentidadGoogle, type ProveedorGoogle, type SecretosOidc } from "./proveedor.js";

const EMISOR_GOOGLE = "https://accounts.google.com";
const ESPERA_MAXIMA_SEGUNDOS = 10;
const NOMBRE_MAXIMO = 160;

const esquemaIdentidad = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().max(320),
  email_verified: z.boolean(),
  name: z.string().optional(),
  hd: z.string().optional(),
});

/** El nombre de Google, recortado; si falta, la parte local del correo. */
function nombreDe(nombre: string | undefined, email: string): string {
  const limpio = [...(nombre ?? "").replaceAll(/\p{Cc}/gu, " ").trim()].slice(0, NOMBRE_MAXIMO).join("").trim();
  return limpio || (email.split("@")[0] ?? email).slice(0, NOMBRE_MAXIMO);
}

/** Código estable del error: el texto o la causa podrían llevar el código de autorización. */
function codigoDe(error: unknown): string {
  const codigo = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof codigo === "string" ? codigo : "desconocido";
}

/** Código de autorización con PKCE, state y nonce, con openid-client. */
export class ProveedorGoogleOidc implements ProveedorGoogle {
  private readonly registro = new Logger("Google");
  private cliente: Promise<oidc.Configuration> | null = null;

  /** `emisor` no es configurable por entorno: solo lo cambian las pruebas. */
  constructor(
    private readonly configuracion: ConfiguracionGoogle,
    private readonly emisor: string = EMISOR_GOOGLE,
  ) {}

  async empezar(): Promise<{ url: string; secretos: SecretosOidc }> {
    const cliente = await this.descubrir();
    const secretos = {
      estado: oidc.randomState(),
      nonce: oidc.randomNonce(),
      verificador: oidc.randomPKCECodeVerifier(),
    };
    const url = oidc.buildAuthorizationUrl(cliente, {
      redirect_uri: this.configuracion.urlRetorno,
      scope: "openid email profile",
      state: secretos.estado,
      nonce: secretos.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(secretos.verificador),
      code_challenge_method: "S256",
      // Los teléfonos de campo se comparten: que cada persona elija su cuenta.
      prompt: "select_account",
    });
    return { url: url.href, secretos };
  }

  async terminar(parametros: URLSearchParams, secretos: SecretosOidc): Promise<IdentidadGoogle> {
    // Solo cambia el aviso a la persona, así que no hace falta validar más que el state.
    if (parametros.get("error") === "access_denied" && parametros.get("state") === secretos.estado) {
      throw new ErrorGoogle("GOOGLE_CANCELADO");
    }
    // La URL se arma con la configurada, no con la cabecera Host.
    const retorno = new URL(this.configuracion.urlRetorno);
    retorno.search = parametros.toString();
    const cliente = await this.descubrir();
    const datos = await this.canjear(cliente, retorno, secretos);

    const identidad = esquemaIdentidad.safeParse(datos);
    const correo = identidad.success ? normalizarEmail(identidad.data.email) : null;
    if (!identidad.success || !correo?.ok) {
      throw new ErrorGoogle("GOOGLE_FALLIDO");
    }
    const { sub, email_verified: verificado, name, hd } = identidad.data;
    if (!verificado) {
      throw new ErrorGoogle("GOOGLE_CORREO_NO_VERIFICADO");
    }
    return {
      sujeto: sub,
      email: correo.email,
      nombre: nombreDe(name, correo.email),
      autoritativo: googleEsAutoridadDelCorreo({ email: correo.email, verificado, dominioOrganizacion: hd }),
    };
  }

  private async canjear(cliente: oidc.Configuration, retorno: URL, secretos: SecretosOidc): Promise<unknown> {
    try {
      const respuesta = await oidc.authorizationCodeGrant(cliente, retorno, {
        expectedState: secretos.estado,
        expectedNonce: secretos.nonce,
        pkceCodeVerifier: secretos.verificador,
        idTokenExpected: true,
      });
      return respuesta.claims();
    } catch (error) {
      this.registro.warn(`Google no completó el acceso (código ${codigoDe(error)})`);
      throw new ErrorGoogle("GOOGLE_FALLIDO");
    }
  }

  /** Metadatos del emisor, una vez por proceso; si falla, se reintenta en la siguiente petición. */
  private async descubrir(): Promise<oidc.Configuration> {
    const { clienteId, secreto } = this.configuracion;
    this.cliente ??= oidc.discovery(new URL(this.emisor), clienteId, secreto, undefined, {
      timeout: ESPERA_MAXIMA_SEGUNDOS,
      execute: this.emisor.startsWith("http://127.0.0.1:") ? [oidc.allowInsecureRequests] : [],
    });
    try {
      return await this.cliente;
    } catch (error) {
      this.cliente = null;
      this.registro.error(`No se pudo contactar con Google (código ${codigoDe(error)})`);
      throw new ErrorGoogle("GOOGLE_FALLIDO");
    }
  }
}
