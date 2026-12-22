import { z } from "zod";

/** `z.httpUrl()` exige un dominio, y aquí son 127.0.0.1. */
const urlHttp = z.url({ protocol: /^https?$/ });

/** Lo que la preparación deja a las pruebas: viaja en una variable de entorno a cada proceso de Playwright. */
const esquemaEntorno = z.object({
  urlWeb: urlHttp,
  urlCorreo: urlHttp,
  urlBaseDatos: z.string().startsWith("postgres"),
  contrasena: z.string().min(10),
  hashContrasena: z.string().startsWith("$argon2id$"),
  empresa: z.object({ id: z.uuid(), codigo: z.string(), zona: z.string() }),
  centros: z.object({
    raiz: z.object({ id: z.uuid(), nombre: z.string(), codigo: z.string() }),
    rama: z.object({ id: z.uuid(), nombre: z.string(), codigo: z.string() }),
  }),
  parque: z.object({ nombre: z.string(), latitud: z.number(), longitud: z.number(), radioMetros: z.number() }),
});

export type Entorno = z.infer<typeof esquemaEntorno>;

const VARIABLE = "CARROUSEL_E2E";

export function guardarEntorno(entorno: Entorno): void {
  process.env[VARIABLE] = JSON.stringify(entorno);
}

let leido: Entorno | null = null;

/** Se lee al usarlo, no al importar: Playwright también carga las pruebas antes de prepararlas. */
export function entorno(): Entorno {
  if (leido === null) {
    const texto = process.env[VARIABLE];
    if (!texto) {
      throw new Error(`Falta ${VARIABLE}: lanza las pruebas con «pnpm e2e», que prepara el entorno.`);
    }
    leido = esquemaEntorno.parse(JSON.parse(texto));
  }
  return leido;
}

/** Para la configuración de Playwright, que también se carga antes de preparar nada. */
export const urlWebPreparada = (): { baseURL?: string } =>
  process.env[VARIABLE] ? { baseURL: entorno().urlWeb } : {};
