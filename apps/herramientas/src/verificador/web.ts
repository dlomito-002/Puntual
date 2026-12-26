import { type CodigoError, ENLACES, ID_APP } from "@carrousel/esquemas";
import { z } from "zod";
import { esquemaSalud, leerJson, motivo, sinCifrarFueraDeLocal } from "../comun/http.js";
import { mensaje } from "../comun/terminal.js";

type Llamar = (url: string, opciones: RequestInit) => Promise<Response>;

const ESPERA_MAXIMA_MS = 10_000;
/** La portada y a donde llevan los correos y Google: direcciones que solo existen dentro de la app. */
const PAGINAS = ["/", ...Object.values(ENLACES)];
/** Con lo que Android abre los enlaces en la APK (README, «App Android»). */
const ASOCIACION_APK = "/.well-known/assetlinks.json";
const NO_ENCONTRADO = 404;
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
const SIN_SESION: CodigoError = "SIN_SESION";
const ORIGEN_NO_PERMITIDO: CodigoError = "ORIGEN_NO_PERMITIDO";

const esquemaFallo = z.object({ ok: z.literal(false), error: z.object({ codigo: z.string() }) });

const esquemaAsociacion = z.array(z.object({ target: z.object({ package_name: z.string().optional() }) }));

interface Contestacion {
  readonly estado: number;
  readonly cabeceras: Headers;
  readonly texto: string;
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

/** Solo es obligatoria si se reparte la APK: que no esté no es un fallo; que esté mal, sí, porque Android no lo dice. */
function revisarAsociacionApk(contestacion: Contestacion): string[] {
  if (contestacion.estado === NO_ENCONTRADO || esLaApp(contestacion)) {
    return [];
  }
  const { estado, cabeceras, texto } = contestacion;
  const esJson = estado === 200 && (cabeceras.get("content-type") ?? "").toLowerCase().startsWith("application/json");
  const nombraLaApp = esquemaAsociacion.safeParse(leerJson(texto)).data?.some(({ target }) => target.package_name === ID_APP);
  return esJson && nombraLaApp
    ? []
    : [`${ASOCIACION_APK} no sirve para abrir los enlaces en la APK: debe responder 200 con application/json y nombrar ${ID_APP} (respondió ${estado}).`];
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
  if (sinCifrarFueraDeLocal(origen)) {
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
    const paginas = [...revisarPaginas(contestadas), ...revisarAsociacionApk(await pedir(ASOCIACION_APK))];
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
