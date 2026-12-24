import { randomUUID } from "node:crypto";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import { entorno } from "../arnes/entorno.js";
import { TELEFONO } from "../arnes/telefono.js";

export { expect };
export { enlaceDelCorreo } from "./correo.js";

export type Rol = "empleado" | "admin";

export interface Persona {
  id: string;
  nombre: string;
  email: string;
}

export const sufijo = (): string => randomUUID().slice(0, 8);

interface Herramientas {
  /** Una persona nueva para cada prueba: así pueden ir en paralelo y repetirse sin estorbarse. */
  crearPersona: (rol: Rol) => Promise<Persona>;
  /** Una página con su propio navegador, sin cookies: otra persona en otro teléfono. */
  otroTelefono: () => Promise<Page>;
}

export const test = base.extend<Herramientas, { baseDatos: pg.Client }>({
  baseDatos: [
    // Playwright pide desestructurar el primer argumento aunque no se use nada de él.
    // eslint-disable-next-line no-empty-pattern
    async ({}, usar) => {
      const cliente = new pg.Client({ connectionString: entorno().urlBaseDatos });
      // Sin escucharlo, que Postgres corte la conexión tumbaría el proceso.
      // Las consultas siguientes ya fallarán con su motivo.
      cliente.on("error", (error) => console.error("Se cortó la conexión de las pruebas con Postgres:", error));
      await cliente.connect();
      try {
        await usar(cliente);
      } finally {
        await cliente.end();
      }
    },
    { scope: "worker" },
  ],
  crearPersona: async ({ baseDatos }, usar) => {
    await usar((rol) => crearPersona(baseDatos, rol));
  },
  // Playwright ya graba en la traza de la prueba los contextos que se abren desde `browser`,
  // y si falla también saca una captura de sus páginas (`test-failed-2.png`, …).
  otroTelefono: async ({ browser }, usar) => {
    let abiertos: readonly BrowserContext[] = [];
    await usar(async () => {
      const contexto = await browser.newContext({ ...TELEFONO, baseURL: entorno().urlWeb });
      abiertos = [...abiertos, contexto];
      return contexto.newPage();
    });
    await Promise.all(abiertos.map((contexto) => contexto.close()));
  },
});

/** Con el correo ya confirmado y en el centro que le toca: el admin en la raíz, el empleado en la rama. */
async function crearPersona(baseDatos: pg.Client, rol: Rol): Promise<Persona> {
  const { hashContrasena, empresa, centros } = entorno();
  const marca = sufijo();
  const nombre = `${rol === "admin" ? "Admin" : "Persona"} ${marca}`;
  const email = `e2e-${marca}@carrousel.test`;
  const { rows } = await baseDatos.query<{ id: string }>(
    "INSERT INTO cuenta (email, nombre, contrasena_hash, email_verificado_en) VALUES ($1, $2, $3, now()) RETURNING id",
    [email, nombre, hashContrasena],
  );
  const id = rows[0]?.id;
  if (!id) {
    throw new Error("No se pudo crear la cuenta");
  }
  await baseDatos.query(
    `INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, empresa.id, rol === "admin" ? centros.raiz.id : centros.rama.id, rol, email, nombre],
  );
  return { id, nombre, email };
}

/** A1: entra con correo y contraseña, como lo haría la persona. */
export async function entrar(pagina: Page, persona: Pick<Persona, "email" | "nombre">): Promise<void> {
  await pagina.goto("/acceso");
  await pagina.getByLabel("Correo").fill(persona.email);
  await pagina.getByLabel("Contraseña", { exact: true }).fill(entorno().contrasena);
  await pagina.getByRole("button", { name: "Entrar" }).click();
  await expect(pagina.getByText(`Hola, ${persona.nombre}.`)).toBeVisible();
}

/**
 * «AAAA-MM-DD» de mañana en la zona de la empresa. Se pide una vez por prueba,
 * para que el inicio y el fin sean del mismo día aunque pase la medianoche.
 */
export function fechaDeManana(): string {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: entorno().empresa.zona,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  const parte = (tipo: Intl.DateTimeFormatPartTypes): number => Number(partes.find((p) => p.type === tipo)?.value);
  // Date.UTC pasa sola al mes o al año siguiente.
  return new Date(Date.UTC(parte("year"), parte("month") - 1, parte("day") + 1)).toISOString().slice(0, 10);
}

/** A metros del centro del parque, hacia el norte: un grado de latitud son unos 111 km. */
export function aMetrosDelParque(metros: number): { latitude: number; longitude: number; accuracy: number } {
  const { latitud, longitud } = entorno().parque;
  return { latitude: latitud + metros / 111_000, longitude: longitud, accuracy: 10 };
}
