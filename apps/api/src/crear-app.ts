import "reflect-metadata";
import cookie from "@fastify/cookie";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module.js";
import type { Configuracion } from "./configuracion/configuracion.js";

/** Construye la aplicación (la usan main.ts y las pruebas de integración). */
export async function crearApp(configuracion: Configuracion): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.con(configuracion), new FastifyAdapter(), {
    logger: ["error", "warn"],
  });
  await app.register(cookie);
  app.enableShutdownHooks();
  await app.init();
  return app;
}
