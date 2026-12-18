import { Body, Controller, Get, HttpCode, Inject, Post } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { UsuarioActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { LIMITADOR_ENTRADAS, type LimitadorIntentos } from "../autenticacion/limitador-intentos.js";
import { ErrorApi } from "../comun/error-api.js";
import { esquemaEntrada, esquemaSalida } from "./esquemas.js";
import { type Jornada, JornadasRepositorio, type ResumenJornadas } from "./jornadas.repositorio.js";

/** B2: marcar entrada y salida. Siempre sobre la jornada propia (RP-04). */
@Controller("jornadas")
export class JornadasController {
  constructor(
    @Inject(JornadasRepositorio) private readonly jornadas: JornadasRepositorio,
    @Inject(LIMITADOR_ENTRADAS) private readonly entradas: LimitadorIntentos,
  ) {}

  @Post("entrada")
  @HttpCode(201)
  async entrar(@Body() cuerpo: unknown, @UsuarioActual() usuario: UsuarioAutenticado): Promise<Jornada> {
    const datos = validar(esquemaEntrada, cuerpo);
    if (this.entradas.estaBloqueada(usuario.id)) {
      throw new ErrorApi(429, "DEMASIADAS_ENTRADAS");
    }
    const jornada = await this.jornadas.entrar(usuario.id, datos);
    this.entradas.registrarFallo(usuario.id);
    return jornada;
  }

  @Post("salida")
  @HttpCode(200)
  salir(@Body() cuerpo: unknown, @UsuarioActual() usuario: UsuarioAutenticado): Promise<Jornada> {
    return this.jornadas.salir(usuario.id, validar(esquemaSalida, cuerpo));
  }

  /** Horas de hoy, la semana y el mes, jornada en curso y últimos marcajes (B1). */
  @Get("resumen")
  resumen(@UsuarioActual() usuario: UsuarioAutenticado): Promise<ResumenJornadas> {
    return this.jornadas.resumen(usuario.id);
  }

  /** Jornada en curso, para la pantalla de marcar (B2). */
  @Get("actual")
  async actual(@UsuarioActual() usuario: UsuarioAutenticado): Promise<{ jornada: Jornada | null }> {
    return { jornada: await this.jornadas.abierta(usuario.id) };
  }
}
