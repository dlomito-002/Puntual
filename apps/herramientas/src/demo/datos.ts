import type { Rol } from "@carrousel/esquemas";

/** La base de `deploy/docker-compose.dev.yml`. */
export const BASE_DE_DESARROLLO = "postgres://carrousel:carrousel_dev@127.0.0.1:5432/carrousel";

/** Con el que se conecta la API en `.env.example`. La clave está publicada: solo vale en una base local. */
export const USUARIO_API = { nombre: "carrousel_api", clave: "api_dev" } as const;

export const CODIGO_DEMO = "DEMO";
export const CLAVE_DEMO = "carrousel-demo-2026";

type CentroDemo = "CC-DIR" | "CC-JAR" | "CC-MAN";

export const CENTROS: readonly { codigo: CentroDemo; nombre: string; padre: CentroDemo | null }[] = [
  { codigo: "CC-DIR", nombre: "Dirección", padre: null },
  { codigo: "CC-JAR", nombre: "Jardines", padre: "CC-DIR" },
  { codigo: "CC-MAN", nombre: "Mantenimiento", padre: "CC-DIR" },
];

/** En la Ciudad de Guatemala: la zona por defecto de una empresa es America/Guatemala. */
export const PARQUE = { codigo: "P-CENTRAL", nombre: "Parque Central", centro: "CC-JAR", latitud: 14.6425, longitud: -90.5133, radioMetros: 150 } as const;

export const PERSONAS: readonly { email: string; nombre: string; rol: Rol; centro: CentroDemo }[] = [
  { email: "super@demo.test", nombre: "Sofía Super", rol: "superadmin", centro: "CC-DIR" },
  { email: "admin@demo.test", nombre: "Andrés Admin", rol: "admin", centro: "CC-JAR" },
  { email: "empleado@demo.test", nombre: "Elena Empleada", rol: "empleado", centro: "CC-JAR" },
];

export const TURNO = { entrada: "08:00", salida: "17:00" } as const;
/** Ayer llegó 25 minutos tarde y se quedó dos horas y media más: así hay algo que revisar y que solicitar. */
export const MARCAJES_DE_AYER = { entrada: "08:25", salida: "19:30", precisionMetros: 10 } as const;
