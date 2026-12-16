import { z } from "zod";

const PUERTO_POR_DEFECTO = 3000;
const PUERTO_MAXIMO = 65_535;
/** 30 días: el personal de campo no debería tener que entrar cada día. */
const VIGENCIA_SESION_HORAS_POR_DEFECTO = 720;
/** 90 días, el máximo que acepta la base de datos (sesion_vigencia_maxima). */
const VIGENCIA_SESION_HORAS_MAXIMA = 2160;
const LIMITE_AUTH_POR_DEFECTO = 10;
const INTENTOS_FALLIDOS_POR_DEFECTO = 10;

/** Un origen web: esquema http(s), host y puerto opcional, sin ruta. */
function esOrigen(valor: string): boolean {
  try {
    const url = new URL(valor);
    return (url.protocol === "https:" || url.protocol === "http:") && url.origin === valor;
  } catch {
    return false;
  }
}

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
  SESION_HORAS: z.coerce
    .number({ error: "SESION_HORAS debe ser un número" })
    .int("SESION_HORAS debe ser un entero")
    .min(1, `SESION_HORAS debe estar entre 1 y ${VIGENCIA_SESION_HORAS_MAXIMA}`)
    .max(VIGENCIA_SESION_HORAS_MAXIMA, `SESION_HORAS debe estar entre 1 y ${VIGENCIA_SESION_HORAS_MAXIMA}`)
    .default(VIGENCIA_SESION_HORAS_POR_DEFECTO),
  LIMITE_AUTH_POR_MINUTO: z.coerce
    .number({ error: "LIMITE_AUTH_POR_MINUTO debe ser un número" })
    .int("LIMITE_AUTH_POR_MINUTO debe ser un entero")
    .min(1, "LIMITE_AUTH_POR_MINUTO debe ser al menos 1")
    .default(LIMITE_AUTH_POR_DEFECTO),
  INTENTOS_FALLIDOS_POR_CUENTA: z.coerce
    .number({ error: "INTENTOS_FALLIDOS_POR_CUENTA debe ser un número" })
    .int("INTENTOS_FALLIDOS_POR_CUENTA debe ser un entero")
    .min(1, "INTENTOS_FALLIDOS_POR_CUENTA debe ser al menos 1")
    .default(INTENTOS_FALLIDOS_POR_DEFECTO),
  PROXIES_CONFIABLES: z.coerce
    .number({ error: "PROXIES_CONFIABLES debe ser un número" })
    .int("PROXIES_CONFIABLES debe ser un entero")
    .min(0, "PROXIES_CONFIABLES no puede ser negativo")
    .default(0),
  ORIGENES_PERMITIDOS: z
    .string()
    .default("")
    .transform((valor) =>
      valor
        .split(",")
        .map((o) => o.trim())
        .filter((o) => o !== ""),
    )
    .refine((origenes) => origenes.every(esOrigen), "ORIGENES_PERMITIDOS debe ser una lista de orígenes https://host[:puerto]"),
});

export interface Configuracion {
  urlBaseDatos: string;
  puerto: number;
  /** Cookie de sesión con Secure. Solo se desactiva explícitamente en desarrollo sin TLS. */
  cookieSegura: boolean;
  /** Duración de una sesión nueva. */
  vigenciaSesionHoras: number;
  /** Peticiones por minuto y por IP a cada ruta de /auth (fuerza bruta). */
  limiteAuthPorMinuto: number;
  /** Fallos de login seguidos por cuenta antes de bloquearla 15 minutos. */
  intentosFallidosPorCuenta: number;
  /** Proxies delante de la API cuyo X-Forwarded-For se acepta (0 = ninguno). Nunca "todos". */
  proxiesConfiables: number;
  /** Orígenes web desde los que se aceptan escrituras con cabecera Origin (CSRF). */
  origenesPermitidos: readonly string[];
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
  const datos = resultado.data;
  return {
    urlBaseDatos: datos.DATABASE_URL,
    puerto: datos.PUERTO,
    cookieSegura: datos.COOKIE_SEGURA === "true",
    vigenciaSesionHoras: datos.SESION_HORAS,
    limiteAuthPorMinuto: datos.LIMITE_AUTH_POR_MINUTO,
    intentosFallidosPorCuenta: datos.INTENTOS_FALLIDOS_POR_CUENTA,
    proxiesConfiables: datos.PROXIES_CONFIABLES,
    origenesPermitidos: datos.ORIGENES_PERMITIDOS,
  };
}
