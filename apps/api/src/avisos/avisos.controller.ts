import { Controller, Get, Inject, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { AdmiteSinPerfil, CuentaActual, HashSesionActual } from "../autenticacion/decoradores.js";
import { Avisos } from "./avisos.js";

/**
 * RNF-14: canal de avisos (Server-Sent Events). Admite cuentas sin perfil: quien
 * espera su alta (A4) se entera así de que la aprobaron.
 */
@AdmiteSinPerfil()
@Controller("avisos")
export class AvisosController {
  constructor(@Inject(Avisos) private readonly avisos: Avisos) {}

  @Get()
  abrir(@CuentaActual() cuentaId: string, @HashSesionActual() hashSesion: Buffer, @Res() respuesta: FastifyReply): void {
    // La respuesta queda abierta y fuera de Fastify: ni envoltorio común ni cierre automático.
    respuesta.hijack();
    this.avisos.conectar(cuentaId, hashSesion, respuesta.raw);
  }
}
