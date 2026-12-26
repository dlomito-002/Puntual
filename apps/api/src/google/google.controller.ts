import { createHash } from "node:crypto";
import { ENLACES } from "@carrousel/esquemas";
import { Body, Controller, Get, HttpCode, Inject, Logger, Post, Query, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { leerCookieSesion, ponerCookieSesion } from "../autenticacion/cookie-sesion.js";
import { Publica } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { aEstadoPublico, type EstadoPublico, ResolutorSesion } from "../autenticacion/resolutor-sesion.js";
import { SesionesRepositorio } from "../autenticacion/sesiones.repositorio.js";
import { emitirToken, hashDelToken } from "../autenticacion/token-sesion.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { Cartero } from "../correo/cartero.js";
import {
  type AccesoEnCurso,
  borrarAcceso,
  esquemaReto,
  guardarAcceso,
  leerAcceso,
  nombreCookieGoogle,
} from "./acceso-en-curso.js";
import { correoGoogleVinculado } from "./correo-vinculacion.js";
import { type AccesoGoogle, GoogleRepositorio } from "./google.repositorio.js";
import { ErrorGoogle, type IdentidadGoogle, PROVEEDOR_GOOGLE, type ProveedorGoogle } from "./proveedor.js";

/** Pantalla de la app web que muestra los fallos de acceso. */
const RUTA_ACCESO = "/acceso";

const esquemaInicio = z.union([
  z.strictObject({ destino: z.literal("web").default("web") }),
  z.strictObject({ destino: z.literal("app"), reto: esquemaReto }),
]);

const esquemaCanje = z.strictObject({
  codigo: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  /** RFC 7636: entre 43 y 128 caracteres no reservados. */
  verificador: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});

/**
 * A1 con Google (RNF-08). La web recibe la cookie de sesión en el retorno. El
 * APK termina en el navegador del sistema, que no comparte cookies con la app:
 * vuelve a ella con un código de un solo uso que solo puede canjear quien
 * empezó el acceso (PKCE).
 */
@Controller("auth/google")
export class GoogleController {
  private readonly registro = new Logger(GoogleController.name);

  constructor(
    @Inject(CONFIGURACION) private readonly configuracion: Configuracion,
    @Inject(PROVEEDOR_GOOGLE) private readonly proveedor: ProveedorGoogle | null,
    @Inject(GoogleRepositorio) private readonly google: GoogleRepositorio,
    @Inject(SesionesRepositorio) private readonly sesiones: SesionesRepositorio,
    @Inject(ResolutorSesion) private readonly resolutor: ResolutorSesion,
    @Inject(Cartero) private readonly cartero: Cartero,
  ) {}

  /** Para que la app muestre el botón solo si funciona. */
  @Publica()
  @Get("disponible")
  disponible(): { disponible: boolean } {
    return { disponible: this.proveedor !== null };
  }

  /** Envía a la página de Google. */
  @Publica()
  @Get()
  async empezar(@Query() consulta: unknown, @Res() respuesta: FastifyReply): Promise<void> {
    const proveedor = this.proveedorActivo();
    const inicio = validar(esquemaInicio, consulta);
    const reto = inicio.destino === "app" ? inicio.reto : null;
    try {
      const { url, secretos } = await proveedor.empezar();
      guardarAcceso(respuesta, { ...secretos, reto }, this.configuracion.cookieSegura);
      this.redirigir(respuesta, url);
    } catch (error) {
      this.redirigir(respuesta, this.urlDeFallo(reto, error));
    }
  }

  /** Google devuelve aquí a la persona. Siempre acaba en la web o en la app, también si falla. */
  @Publica()
  @Get("retorno")
  async retorno(@Req() peticion: FastifyRequest, @Res() respuesta: FastifyReply): Promise<void> {
    const proveedor = this.proveedorActivo();
    const acceso = leerAcceso(peticion.cookies[nombreCookieGoogle(this.configuracion.cookieSegura)]);
    borrarAcceso(respuesta, this.configuracion.cookieSegura);
    try {
      if (!acceso) {
        throw new ErrorGoogle("GOOGLE_FALLIDO");
      }
      const identidad = await proveedor.terminar(new URL(peticion.url, "http://interno").searchParams, acceso);
      this.redirigir(respuesta, await this.completar(acceso, identidad, peticion, respuesta));
    } catch (error) {
      this.redirigir(respuesta, this.urlDeFallo(acceso?.reto ?? null, error));
    }
  }

  /** App móvil: cambia el código recibido por la cookie de sesión. */
  @Publica()
  @Post("canje")
  @HttpCode(200)
  async canjear(
    @Body() cuerpo: unknown,
    @Req() peticion: FastifyRequest,
    @Res({ passthrough: true }) respuesta: FastifyReply,
  ): Promise<EstadoPublico> {
    this.proveedorActivo();
    const { codigo, verificador } = validar(esquemaCanje, cuerpo);
    const hashCodigo = hashDelToken(codigo);
    if (!hashCodigo) {
      throw new ErrorApi(400, "SOLICITUD_INVALIDA");
    }
    const token = emitirToken();
    const reto = createHash("sha256").update(verificador).digest();
    const expiraEn = await this.google.canjearCodigo(hashCodigo, reto, token.hash, this.configuracion.vigenciaSesionHoras);
    if (!expiraEn) {
      throw new ErrorApi(400, "ENLACE_INVALIDO");
    }
    await this.sesiones.revocarCookie(leerCookieSesion(peticion, this.configuracion.cookieSegura));
    ponerCookieSesion(respuesta, token.valor, expiraEn, this.configuracion.cookieSegura);
    return aEstadoPublico(await this.resolutor.resolver(token.valor));
  }

  /** Abre la sesión (web) o emite el código (app) y devuelve adónde volver. */
  private async completar(
    acceso: AccesoEnCurso,
    identidad: IdentidadGoogle,
    peticion: FastifyRequest,
    respuesta: FastifyReply,
  ): Promise<string> {
    const token = emitirToken();
    if (acceso.reto) {
      const resultado = await this.google.emitirCodigo(identidad, token.hash, Buffer.from(acceso.reto, "base64url"));
      this.exigirVinculable(resultado);
      this.avisar(resultado, identidad.email);
      return `${this.urlDeLaApk()}#codigo=${token.valor}`;
    }
    const sesion = await this.google.iniciarSesion(identidad, token.hash, this.configuracion.vigenciaSesionHoras);
    this.exigirVinculable(sesion);
    this.avisar(sesion.resultado, identidad.email);
    await this.sesiones.revocarCookie(leerCookieSesion(peticion, this.configuracion.cookieSegura));
    ponerCookieSesion(respuesta, token.valor, sesion.expiraEn, this.configuracion.cookieSegura);
    return `${this.configuracion.urlApp}/`;
  }

  private exigirVinculable<T>(valor: T | null): asserts valor is T {
    if (valor === null) {
      throw new ErrorGoogle("GOOGLE_NO_VINCULABLE");
    }
  }

  private avisar(resultado: AccesoGoogle["resultado"], email: string): void {
    if (resultado === "vinculada" || resultado === "recuperada") {
      const mensaje = correoGoogleVinculado(this.configuracion.correoRemitente, email, resultado === "recuperada");
      this.cartero.enviarEnSegundoPlano(() => Promise.resolve(mensaje));
    }
  }

  /** Android abre esta dirección en la APK (App Link). Si no, la web ofrece volver a ella. */
  private urlDeLaApk(): string {
    return `${this.configuracion.urlApp}${ENLACES.volverDeGoogle}`;
  }

  private proveedorActivo(): ProveedorGoogle {
    if (!this.proveedor) {
      throw new ErrorApi(404, "NO_ENCONTRADO");
    }
    return this.proveedor;
  }

  private urlDeFallo(reto: string | null, error: unknown): string {
    if (!(error instanceof ErrorGoogle)) {
      this.registro.error("Error en el acceso con Google", error instanceof Error ? error.stack : String(error));
    }
    const motivo = error instanceof ErrorGoogle ? error.motivo : "ERROR_INTERNO";
    const base = reto ? this.urlDeLaApk() : `${this.configuracion.urlApp}${RUTA_ACCESO}`;
    return `${base}#error=${motivo}`;
  }

  /** La URL de retorno lleva códigos: ni se guarda en caché ni sale en el Referer. */
  private redirigir(respuesta: FastifyReply, url: string): void {
    void respuesta.header("cache-control", "no-store").header("referrer-policy", "no-referrer").redirect(url, 302);
  }
}
