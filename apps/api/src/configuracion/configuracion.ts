import { normalizarEmail } from "@carrousel/dominio";
import { z } from "zod";

const PUERTO_POR_DEFECTO = 3000;
const PUERTO_MAXIMO = 65_535;
/** 30 días: el personal de campo no debería tener que entrar cada día. */
const VIGENCIA_SESION_HORAS_POR_DEFECTO = 720;
/** 90 días, el máximo que acepta la base de datos (sesion_vigencia_maxima). */
const VIGENCIA_SESION_HORAS_MAXIMA = 2160;
const LIMITE_AUTH_POR_DEFECTO = 10;
const INTENTOS_FALLIDOS_POR_DEFECTO = 10;
/** Un enlace de recuperación dura una hora salvo que se configure otra cosa. */
const VIGENCIA_RECUPERACION_POR_DEFECTO = 60;
const VIGENCIA_RECUPERACION_MINIMA = 5;
/** 24 horas, el máximo que acepta la base de datos (recuperacion_vigencia_maxima). */
const VIGENCIA_RECUPERACION_MAXIMA = 1440;
const RANGO_RECUPERACION = `RECUPERACION_MINUTOS debe estar entre ${VIGENCIA_RECUPERACION_MINIMA} y ${VIGENCIA_RECUPERACION_MAXIMA}`;

/** Un origen web: esquema http(s), host y puerto opcional, sin ruta. */
function esOrigen(valor: string): boolean {
  try {
    const url = new URL(valor);
    return (url.protocol === "https:" || url.protocol === "http:") && url.origin === valor;
  } catch {
    return false;
  }
}

/** Los enlaces con token van por https; http solo en la máquina local (desarrollo). */
const esUrlApp = (valor: string): boolean => {
  if (!esOrigen(valor)) {
    return false;
  }
  const { protocol, hostname } = new URL(valor);
  return protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1";
};

/** Un correo ya normalizado (el remitente de los correos del sistema). */
const esCorreo = (valor: string): boolean => {
  const resultado = normalizarEmail(valor);
  return resultado.ok && resultado.email === valor;
};

/** El retorno de OAuth va por https; http solo en la máquina local. Admite ruta, no query ni fragmento. */
const esUrlRetorno = (valor: string): boolean =>
  URL.canParse(valor) && esUrlApp(new URL(valor).origin) && !/[?#\\\s@]/.test(valor);

/**
 * Enlace que abre el APK: esquema propio con punto (com.empresa.app://acceso) o
 * App Link https. El punto descarta esquemas del navegador (javascript:, data:…).
 */
const esUrlAppMovil = (valor: string): boolean =>
  /^(https|[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+):\/\/[^?#\s]+$/.test(valor);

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
  SMTP_URL: z
    .string({ error: "SMTP_URL es obligatoria" })
    .regex(/^smtps?:\/\//, "SMTP_URL debe ser una URL smtp:// o smtps://"),
  CORREO_REMITENTE: z
    .string({ error: "CORREO_REMITENTE es obligatorio" })
    .refine(esCorreo, "CORREO_REMITENTE debe ser un correo en minúsculas"),
  URL_APP: z
    .string({ error: "URL_APP es obligatoria" })
    .refine(esUrlApp, "URL_APP debe ser un origen https://host[:puerto], sin ruta (http solo en local)"),
  RECUPERACION_MINUTOS: z.coerce
    .number({ error: "RECUPERACION_MINUTOS debe ser un número" })
    .int("RECUPERACION_MINUTOS debe ser un entero")
    .min(VIGENCIA_RECUPERACION_MINIMA, RANGO_RECUPERACION)
    .max(VIGENCIA_RECUPERACION_MAXIMA, RANGO_RECUPERACION)
    .default(VIGENCIA_RECUPERACION_POR_DEFECTO),
  GOOGLE_CLIENT_ID: z.string().min(1, "GOOGLE_CLIENT_ID no puede estar vacío").optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1, "GOOGLE_CLIENT_SECRET no puede estar vacío").optional(),
  GOOGLE_URL_RETORNO: z
    .string()
    .refine(esUrlRetorno, "GOOGLE_URL_RETORNO debe ser una URL https sin parámetros (http solo en local)")
    .optional(),
  URL_APP_MOVIL: z
    .string()
    .refine(esUrlAppMovil, "URL_APP_MOVIL debe ser un enlace como com.empresa.app://acceso o https://…")
    .optional(),
});

/** Cliente OAuth de Google (consola de Google Cloud, tipo "Aplicación web"). */
export interface ConfiguracionGoogle {
  clienteId: string;
  secreto: string;
  /** URL pública de /auth/google/retorno, tal como está registrada en Google. */
  urlRetorno: string;
}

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
  /** Servidor de correo saliente (puede llevar credenciales: nunca se registra). */
  smtpUrl: string;
  /** Dirección "De" de los correos del sistema. */
  correoRemitente: string;
  /** Origen de la app web; los enlaces de los correos apuntan aquí. */
  urlApp: string;
  /** Duración de un enlace de recuperación de contraseña. */
  vigenciaRecuperacionMinutos: number;
  /** Acceso con Google; null lo desactiva. */
  google: ConfiguracionGoogle | null;
  /** Enlace que devuelve al APK tras entrar con Google; null si no hay app móvil. */
  urlAppMovil: string | null;
}

type Entorno = z.infer<typeof esquemaEntorno>;

/**
 * Otra app instalada puede registrar el mismo esquema propio, pero no un App
 * Link https verificado: en producción solo se admite este último.
 */
function enlaceAppMovil({ URL_APP: urlApp, URL_APP_MOVIL: urlAppMovil }: Entorno): string | null {
  if (urlAppMovil && urlApp.startsWith("https://") && !urlAppMovil.startsWith("https://")) {
    throw new Error("Configuración inválida: URL_APP_MOVIL debe ser un App Link https (esquema propio solo en local)");
  }
  return urlAppMovil ?? null;
}

/** Las tres variables de Google van juntas: con solo alguna, la API no arranca. */
function configuracionGoogle(datos: Entorno): ConfiguracionGoogle | null {
  const { GOOGLE_CLIENT_ID: clienteId, GOOGLE_CLIENT_SECRET: secreto, GOOGLE_URL_RETORNO: urlRetorno } = datos;
  if (clienteId && secreto && urlRetorno) {
    return { clienteId, secreto, urlRetorno };
  }
  if (clienteId || secreto || urlRetorno) {
    throw new Error(
      "Configuración inválida: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y GOOGLE_URL_RETORNO van juntas o ninguna",
    );
  }
  return null;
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
    smtpUrl: datos.SMTP_URL,
    correoRemitente: datos.CORREO_REMITENTE,
    urlApp: datos.URL_APP,
    vigenciaRecuperacionMinutos: datos.RECUPERACION_MINUTOS,
    google: configuracionGoogle(datos),
    urlAppMovil: enlaceAppMovil(datos),
  };
}
