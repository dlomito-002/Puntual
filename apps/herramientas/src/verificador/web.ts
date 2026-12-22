import type { CodigoError } from "@carrousel/esquemas";
import { z } from "zod";
import { mensaje } from "../comun/terminal.js";

type Llamar = (url: string, opciones: RequestInit) => Promise<Response>;

const ESPERA_MAXIMA_MS = 10_000;
/** La portada y a donde llevan los correos: direcciones que solo existen dentro de la app. */
const PAGINAS = ["/", "/invitacion", "/restablecer-contrasena", "/confirmar-correo"];
/** Donde se monta la app (apps/web/index.html). */
const MARCA_DE_LA_APP = 'id="raiz"';
/** Las que tiene que añadir el proxy (README), y cómo las lee un navegador: el resto de la política ya va en la página. */
const CABECERAS: readonly { nombre: string; valor: string; cumple: (enviada: string) => boolean }[] = [
  { nombre: "Referrer-Policy", valor: "no-referrer", cumple: (enviada) => enviada.split(",").at(-1)?.trim() === "no-referrer" },
  { nombre: "X-Content-Type-Options", valor: "nosniff", cumple: (enviada) => enviada.split(",")[0]?.trim() === "nosniff" },
  {
    nombre: "Content-Security-Policy",
    valor: "frame-ancestors 'none'",
    cumple: (enviada) => enviada.split(/[;,]/).some((directiva) => directiva.trim().replaceAll(/\s+/g, " ") === "frame-ancestors 'none'"),
  },
];
/** Un sitio que no es el nuestro: `.invalid` no existe nunca. */
const ORIGEN_AJENO = "https://otro-sitio.invalid";
const LOCALES = new Set(["localhost", "127.0.0.1"]);
const SIN_SESION: CodigoError = "SIN_SESION";
const ORIGEN_NO_PERMITIDO: CodigoError = "ORIGEN_NO_PERMITIDO";

const esquemaSalud = z.object({ ok: z.literal(true), datos: z.object({ estado: z.literal("ok") }) });
const esquemaFallo = z.object({ ok: z.literal(false), error: z.object({ codigo: z.string() }) });

interface Contestacion {
  readonly estado: number;
  readonly cabeceras: Headers;
  readonly texto: string;
}

function leerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}
/** `fetch` solo dice «fetch failed»: el motivo va en la causa, que a veces solo trae un código. */
function motivo(error: unknown): string {
  const causa: unknown = error instanceof Error && error.cause !== undefined ? error.cause : error;
  return mensaje(causa) || (causa as { code?: string }).code || mensaje(error);
}
const codigoDe = ({ texto }: Contestacion): string | undefined => esquemaFallo.safeParse(leerJson(texto)).data?.error.codigo;

const esLaApp = ({ estado, texto }: Contestacion): boolean => estado === 200 && texto.includes(MARCA_DE_LA_APP);

function revisarPaginas(paginas: readonly (readonly [ruta: string, contestacion: Contestacion])[]): string[] {
  const deLaApp = paginas.filter(([, contestacion]) => esLaApp(contestacion));
  return [
    ...paginas.filter(([, contestacion]) => !esLaApp(contestacion)).map(([ruta, { estado }]) => `${ruta} no devuelve la app (respondió ${estado}).`),
    ...CABECERAS.flatMap(({ nombre, valor, cumple }) => {
      const sinElla = deLaApp.filter(([, { cabeceras }]) => !cumple((cabeceras.get(nombre) ?? "").toLowerCase()));
      return sinElla.length === 0 ? [] : [`Falta la cabecera ${nombre}: ${valor} en ${sinElla.map(([ruta]) => ruta).join(", ")}.`];
    }),
  ];
}

function revisarEscrituras(origen: string, propia: Contestacion, ajena: Contestacion): string[] {
  if (codigoDe(propia) === ORIGEN_NO_PERMITIDO) {
    return [`La API rechaza lo que se envía desde ${origen}: añádelo a ORIGENES_PERMITIDOS.`];
  }
  if (propia.estado !== 200) {
    return [`La API no acepta escrituras: POST /api/auth/logout respondió ${propia.estado}.`];
  }
  return codigoDe(ajena) === ORIGEN_NO_PERMITIDO
    ? []
    : ["La API acepta escrituras desde otro sitio: el proxy tiene que pasarle la cabecera Origin tal como llega."];
}

/**
 * Revisa la app publicada desde fuera, como la ve un navegador: que el proxy sirva la web y la API
 * en el mismo origen y con sus cabeceras. No inicia sesión ni cambia nada.
 */
export async function revisarWeb(origen: string, llamar: Llamar = fetch): Promise<string[]> {
  const { protocol, hostname } = new URL(origen);
  if (protocol !== "https:" && !LOCALES.has(hostname)) {
    return [`${origen} no usa https: ni la sesión ni la ubicación funcionan sin él.`];
  }
  const pedir = async (ruta: string, opciones: RequestInit = {}): Promise<Contestacion> => {
    try {
      const respuesta = await llamar(`${origen}${ruta}`, { redirect: "manual", signal: AbortSignal.timeout(ESPERA_MAXIMA_MS), ...opciones });
      return { estado: respuesta.status, cabeceras: respuesta.headers, texto: await respuesta.text() };
    } catch (error) {
      throw new Error(`No se pudo abrir ${origen}${ruta}: ${motivo(error)}`, { cause: error });
    }
  };

  try {
    const contestadas: (readonly [string, Contestacion])[] = [];
    for (const ruta of PAGINAS) {
      contestadas.push([ruta, await pedir(ruta)]);
    }
    const paginas = revisarPaginas(contestadas);
    const salud = await pedir("/api/salud");
    if (!esquemaSalud.safeParse(leerJson(salud.texto)).success) {
      return [...paginas, `La API no responde en /api/salud (respondió ${salud.estado}).`];
    }
    const privada = await pedir("/api/yo");
    // Cerrar una sesión que no hay: la única escritura que no hace nada.
    const cerrarSesion = (desde: string) => pedir("/api/auth/logout", { method: "POST", headers: { origin: desde } });
    return [
      ...paginas,
      ...(codigoDe(privada) === SIN_SESION ? [] : [`/api/yo debería pedir la sesión (401 ${SIN_SESION}) y respondió ${privada.estado}.`]),
      ...revisarEscrituras(origen, await cerrarSesion(origen), await cerrarSesion(ORIGEN_AJENO)),
    ];
  } catch (error) {
    return [mensaje(error)];
  }
}
