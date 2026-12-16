import { z } from "zod";

const PUERTO_POR_DEFECTO = 3000;
const PUERTO_MAXIMO = 65_535;

const esquemaEntorno = z.object({
  DATABASE_URL: z
    .string({ error: "DATABASE_URL es obligatoria" })
    .regex(/^postgres(ql)?:\/\//, "DATABASE_URL debe ser una URL de Postgres"),
  PUERTO: z.coerce
    .number({ error: "PUERTO debe ser un número" })
    .int("PUERTO debe ser un entero")
    .min(1, "PUERTO debe estar entre 1 y 65535")
    .max(PUERTO_MAXIMO, "PUERTO debe estar entre 1 y 65535")
    .default(PUERTO_POR_DEFECTO),
  COOKIE_SEGURA: z.enum(["true", "false"]).default("true"),
});

export interface Configuracion {
  urlBaseDatos: string;
  puerto: number;
  /** Cookie de sesión con Secure. Solo se desactiva explícitamente en desarrollo sin TLS. */
  cookieSegura: boolean;
}

/**
 * RNF-06: valida la configuración al arrancar. Los mensajes nombran la
 * variable que falla, nunca su valor (puede contener credenciales).
 */
export function cargarConfiguracion(entorno: Record<string, string | undefined>): Configuracion {
  const resultado = esquemaEntorno.safeParse(entorno);
  if (!resultado.success) {
    const problemas = resultado.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Configuración inválida: ${problemas}`);
  }
  const { DATABASE_URL, PUERTO, COOKIE_SEGURA } = resultado.data;
  return { urlBaseDatos: DATABASE_URL, puerto: PUERTO, cookieSegura: COOKIE_SEGURA === "true" };
}
