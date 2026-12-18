import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ErrorApi } from "../comun/error-api.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { Contrasenas } from "./contrasenas.js";
import { borrarCookieSesion, leerCookieSesion, ponerCookieSesion } from "./cookie-sesion.js";
import { CredencialCambiada, CuentasRepositorio } from "./cuentas.repositorio.js";
import type { UsuarioAutenticado } from "./decidir-acceso.js";
import { HashSesionActual, Publica, UsuarioActual } from "./decoradores.js";
import { esquemaCambioContrasena, esquemaLogin, esquemaRegistro, validar } from "./esquemas.js";
import { LIMITADOR_INTENTOS, type LimitadorIntentos } from "./limitador-intentos.js";
import { VerificadorCorreo } from "../verificacion/verificador-correo.js";
import { aEstadoPublico, type EstadoPublico, ResolutorSesion } from "./resolutor-sesion.js";
import { SesionesRepositorio } from "./sesiones.repositorio.js";
import { emitirToken } from "./token-sesion.js";

@Controller("auth")
export class AutenticacionController {
  constructor(
    @Inject(CONFIGURACION) private readonly configuracion: Configuracion,
    @Inject(CuentasRepositorio) private readonly cuentas: CuentasRepositorio,
    @Inject(SesionesRepositorio) private readonly sesiones: SesionesRepositorio,
    @Inject(ResolutorSesion) private readonly resolutor: ResolutorSesion,
    @Inject(Contrasenas) private readonly contrasenas: Contrasenas,
    @Inject(LIMITADOR_INTENTOS) private readonly limitador: LimitadorIntentos,
    @Inject(VerificadorCorreo) private readonly verificador: VerificadorCorreo,
  ) {}

  /** A2: crea la cuenta (sin perfil), inicia sesión y envía el enlace que confirma el correo. */
  @Publica()
  @Post("registro")
  @HttpCode(201)
  async registrar(@Body() cuerpo: unknown, @Res({ passthrough: true }) respuesta: FastifyReply): Promise<EstadoPublico> {
    const { email, contrasena, nombre } = validar(esquemaRegistro, cuerpo);
    const token = emitirToken();
    const registrada = await this.cuentas.registrar(
      email,
      nombre,
      await this.contrasenas.hashear(contrasena),
      token.hash,
      this.configuracion.vigenciaSesionHoras,
    );
    if (registrada.tipo === "correo_en_uso") {
      throw new ErrorApi(409, "CORREO_EN_USO");
    }
    if (registrada.tipo === "correo_invalido") {
      throw new ErrorApi(400, "SOLICITUD_INVALIDA");
    }
    this.verificador.enviarEnSegundoPlano(registrada.id, token.hash);
    ponerCookieSesion(respuesta, token.valor, registrada.expiraEn, this.configuracion.cookieSegura);
    return { estado: "sin_perfil" };
  }

  /**
   * A1: mismo error para correo inexistente y contraseña incorrecta. Los fallos
   * cuentan por correo (exista o no, para no revelar cuáles existen).
   */
  @Publica()
  @Post("login")
  @HttpCode(200)
  async iniciarSesion(
    @Body() cuerpo: unknown,
    @Req() peticion: FastifyRequest,
    @Res({ passthrough: true }) respuesta: FastifyReply,
  ): Promise<EstadoPublico> {
    const { email, contrasena } = validar(esquemaLogin, cuerpo);
    if (this.limitador.estaBloqueada(email)) {
      throw new ErrorApi(429, "DEMASIADAS_SOLICITUDES");
    }
    const credenciales = await this.cuentas.credenciales(email);
    const hashVerificado = credenciales?.contrasenaHash ?? null;
    const valida = await this.contrasenas.verificar(hashVerificado, contrasena);
    if (!credenciales || !hashVerificado || !valida) {
      this.limitador.registrarFallo(email);
      throw new ErrorApi(401, "CREDENCIALES_INVALIDAS");
    }
    this.limitador.reiniciar(email);

    await this.sesiones.revocarCookie(leerCookieSesion(peticion, this.configuracion.cookieSegura));
    const token = emitirToken();
    const expiraEn = await this.cuentas
      .iniciarSesion(token.hash, credenciales.id, this.configuracion.vigenciaSesionHoras, hashVerificado)
      .catch((error: unknown) => {
        // La contraseña se restableció mientras tanto: la que se usó ya no vale.
        throw error instanceof CredencialCambiada ? new ErrorApi(401, "CREDENCIALES_INVALIDAS") : error;
      });
    ponerCookieSesion(respuesta, token.valor, expiraEn, this.configuracion.cookieSegura);
    return aEstadoPublico(await this.resolutor.resolver(token.valor));
  }

  /** Cierra la sesión de la cookie, si la hay. Siempre borra la cookie. */
  @Publica()
  @Post("logout")
  @HttpCode(200)
  async cerrarSesion(
    @Req() peticion: FastifyRequest,
    @Res({ passthrough: true }) respuesta: FastifyReply,
  ): Promise<{ cerrada: true }> {
    await this.sesiones.revocarCookie(leerCookieSesion(peticion, this.configuracion.cookieSegura));
    borrarCookieSesion(respuesta, this.configuracion.cookieSegura);
    return { cerrada: true };
  }

  /** A5: adónde enviar a la persona al abrir la app. */
  @Publica()
  @Get("estado")
  async estado(@Req() peticion: FastifyRequest): Promise<EstadoPublico> {
    return aEstadoPublico(await this.resolutor.resolver(leerCookieSesion(peticion, this.configuracion.cookieSegura)));
  }

  /** A3: cambia la contraseña y cierra las demás sesiones de la cuenta. */
  @Post("contrasena")
  @HttpCode(200)
  async cambiarContrasena(
    @Body() cuerpo: unknown,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @HashSesionActual() hashSesion: Buffer,
  ): Promise<{ cambiada: true }> {
    const { actual, nueva } = validar(esquemaCambioContrasena, cuerpo);
    const hashGuardado = await this.cuentas.miContrasenaHash(usuario.id);
    if (!(await this.contrasenas.verificar(hashGuardado, actual)) || !hashGuardado) {
      throw new ErrorApi(400, "CONTRASENA_INCORRECTA");
    }
    await this.cuentas
      .cambiarMiContrasena(usuario.id, await this.contrasenas.hashear(nueva), hashSesion, hashGuardado)
      .catch((error: unknown) => {
        // La cuenta se recuperó mientras tanto: esta sesión ya no existe.
        throw error instanceof CredencialCambiada ? new ErrorApi(401, "SESION_INVALIDA") : error;
      });
    return { cambiada: true };
  }
}
