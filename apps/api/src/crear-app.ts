import "reflect-metadata";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { FastifyRequest } from "fastify";
import { AppModule } from "./app.module.js";
import { ErrorApi } from "./comun/error-api.js";
import { verificarOrigen } from "./comun/origen.js";
import type { Configuracion } from "./configuracion/configuracion.js";
import type { TransporteCorreo } from "./correo/correo.js";
import { transporteSmtp } from "./correo/smtp.js";
import type { ProveedorGoogle } from "./google/proveedor.js";
import { ProveedorGoogleOidc } from "./google/proveedor-oidc.js";

/**
 * Límite general por IP y minuto, solo contra abusos: cien personas con la misma
 * wifi abren la app y marcan a la vez al empezar el turno, y ningún marcaje debe
 * rechazarse por eso. /auth usa el de la configuración (fuerza bruta).
 */
const LIMITE_GENERAL_POR_MINUTO = 1500;
const PREFIJO_AUTH = "/auth/";
/**
 * Lo que la app pide al abrirse y al salir. No prueba credenciales (el token de
 * sesión son 256 bits) y muchas personas comparten IP en un parque: al acabar
 * el turno todas deben poder cerrar sesión.
 */
const AUTH_SIN_LIMITE_ESTRICTO = new Set([
  "GET /auth/estado",
  "GET /auth/alta",
  "GET /auth/google/disponible",
  "POST /auth/logout",
]);

/**
 * Ruta registrada que atendió la petición (p. ej. "/auth/login"), no la URL
 * tal como llegó: así "/%61uth/login" cuenta igual que "/auth/login" (H1).
 */
const rutaDe = (peticion: FastifyRequest): string | undefined => peticion.routeOptions.url;
const esAuth = (peticion: FastifyRequest): boolean => {
  const ruta = rutaDe(peticion) ?? "";
  return ruta.startsWith(PREFIJO_AUTH) && !AUTH_SIN_LIMITE_ESTRICTO.has(`${peticion.method} ${ruta}`);
};

export interface OpcionesApp {
  /** Sustituye al SMTP de la configuración (pruebas). */
  transporteCorreo?: TransporteCorreo;
  /** Sustituye a Google (pruebas). */
  proveedorGoogle?: ProveedorGoogle;
}

/** Construye la aplicación (la usan main.ts y las pruebas de integración). */
export async function crearApp(configuracion: Configuracion, opciones: OpcionesApp = {}): Promise<NestFastifyApplication> {
  const transporteCorreo = opciones.transporteCorreo ?? transporteSmtp(configuracion.smtpUrl);
  const proveedorGoogle =
    opciones.proveedorGoogle ?? (configuracion.google ? new ProveedorGoogleOidc(configuracion.google) : null);
  // trustProxy: solo el número exacto de saltos; "true" permitiría falsear la IP (H2).
  // Equivale a trustProxy: n (proxy-addr confía en los n saltos más cercanos).
  const saltos = configuracion.proxiesConfiables;
  const adaptador = new FastifyAdapter({
    trustProxy: saltos > 0 ? (_direccion: string, salto: number) => salto < saltos : false,
  });
  // bodyParser: false → Nest no registra el parser de formularios. Se quita
  // también text/plain: solo se aceptan cuerpos JSON, que un formulario de otro
  // sitio no puede enviar sin CORS (defensa CSRF además de SameSite y Origin).
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.con(configuracion, transporteCorreo, proveedorGoogle), adaptador, {
    logger: ["error", "warn"],
    bodyParser: false,
  });
  const fastify = app.getHttpAdapter().getInstance();
  fastify.removeContentTypeParser("text/plain");
  fastify.addHook("onRequest", verificarOrigen(configuracion.origenesPermitidos));

  await app.register(cookie);
  await app.register(rateLimit, {
    timeWindow: "1 minute",
    max: (peticion) => (esAuth(peticion) ? configuracion.limiteAuthPorMinuto : LIMITE_GENERAL_POR_MINUTO),
    // Cada ruta de /auth lleva su propio contador por IP.
    keyGenerator: (peticion) => (esAuth(peticion) ? `${peticion.ip}|${rutaDe(peticion) ?? ""}` : peticion.ip),
    // Lo que devuelve se lanza: el filtro global lo pasa al envoltorio común.
    errorResponseBuilder: () => new ErrorApi(429, "DEMASIADAS_SOLICITUDES"),
  });
  app.enableShutdownHooks();
  await app.init();
  return app;
}
