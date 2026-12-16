import { Controller, Get } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { Publica, UsuarioActual } from "../src/autenticacion/decoradores.js";
import type { UsuarioAutenticado } from "../src/autenticacion/decidir-acceso.js";
import { Test } from "@nestjs/testing";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { FiltroErrores } from "../src/comun/filtro-errores.js";

/** Ruta mal configurada: pública pero pide el usuario. Debe fallar cerrado. */
@Controller("mal-configurada")
class RutaMalConfigurada {
  @Publica()
  @Get()
  leer(@UsuarioActual() usuario: UsuarioAutenticado): string {
    return usuario.id;
  }
}

describe("@UsuarioActual", () => {
  it("RP-01: sin usuario autenticado responde 401 en vez de continuar", async () => {
    const modulo = await Test.createTestingModule({ controllers: [RutaMalConfigurada] }).compile();
    const app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.useGlobalFilters(new FiltroErrores());
    await app.init();
    try {
      const r = await app.inject({ method: "GET", url: "/mal-configurada" });
      expect(r.statusCode).toBe(401);
      expect(r.json().error.codigo).toBe("SIN_SESION");
    } finally {
      await app.close();
    }
  });
});
