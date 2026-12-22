import { parseArgs } from "node:util";
import { esquemaEstado } from "@carrousel/esquemas";
import { z } from "zod";
import { esLocal, esquemaSalud, leerJson, leerOrigen, motivo, sinCifrarFueraDeLocal } from "../comun/http.js";
import { type Entorno, type Escribir, lanzarSiEsElPrincipal, mensaje, SALIDA_BIEN, SALIDA_FALLO, SALIDA_USO, sinSeparador } from "../comun/terminal.js";
import { type Contestacion, direccionDe, enviar, esInicioDeSesion, MAXIMO_RESPUESTA, PREFIJO_API } from "./api.js";
import { type Entrada, entradaDelProceso } from "./entrada.js";
import { aplicarCookies, GALLETAS_VACIAS, type Galletas, tieneSesion } from "./galletas.js";
import { leerOrden, type Metodo, type Orden } from "./ordenes.js";

const USO = [
  "Uso: pnpm consola --url <https://dirección-de-la-app>",
  "",
  "Envía peticiones a la API como varias personas a la vez, para probar permisos y reglas sin pasar por la app.",
  "Pide la contraseña al entrar, sin que se vea, y no guarda nada en disco. Al terminar cierra las sesiones.",
  "En local, con pnpm dev: --url http://localhost:5173",
];
const AYUDA = [
  "entrar <nombre> <correo>              inicia sesión y te pide la contraseña; <nombre> es como la llamas aquí",
  "como <nombre> <MÉTODO> <ruta> [JSON]  envía una petición con su sesión: como ana GET /yo",
  "<MÉTODO> <ruta> [JSON]                la envía sin sesión: GET /salud",
  "quienes                               con quién has entrado",
  "salir <nombre>                        cierra su sesión",
  "fin (o Control+D)                     cierra todas las sesiones y termina; Control+C corta además lo que esté en curso",
  `Las rutas son las de la API, sin ${PREFIJO_API}: /yo, /solicitudes/pendientes, /equipo/jornadas?revisar=true…`,
  "Una orden con una contraseña escrita (cambiarla, restablecerla…) no queda en el historial, pero sí en la pantalla.",
];
/** Lo que se enseña de una respuesta que no es JSON, como la página de la app si la ruta no existe. */
const LIMITE_TEXTO = 2000;
/** De un JSON largo, lo que cabe en el historial de la terminal sin perder lo anterior. */
const LIMITE_LINEAS = 1000;
/** Cerrar una sesión es inmediato: si no contesta, no hay que esperar tanto como a un reporte. */
const ESPERA_CIERRE_MS = 10_000;

const esquemaFallo = z.object({ ok: z.literal(false), error: z.object({ codigo: z.string(), mensaje: z.string() }) });
const esquemaEntrada = z.object({ ok: z.literal(true), datos: esquemaEstado });
const ESTADOS = { sin_sesion: "sin sesión", sin_perfil: "sin perfil", perfil_inactivo: "de baja", empresa_inactiva: "con la empresa desactivada" };
/** Caracteres de control salvo el salto de línea y el tabulador: con ellos un servidor podría borrar la pantalla o pintar otra cosa. */
const CONTROL = /[^\P{Cc}\n\t]/gu;

interface Sesion {
  readonly correo: string;
  readonly galletas: Galletas;
}
type Sesiones = ReadonlyMap<string, Sesion>;

interface Consola {
  readonly origen: string;
  readonly entrada: Entrada;
  readonly escribir: Escribir;
}

type Opciones = { readonly ayuda: true } | { readonly origen: string } | { readonly error: readonly string[] };

function leerOpciones(argumentos: readonly string[]): Opciones {
  try {
    const { values } = parseArgs({ args: sinSeparador(argumentos), options: { url: { type: "string" }, ayuda: { type: "boolean", short: "h" } } });
    if (values.ayuda) {
      return { ayuda: true };
    }
    if (values.url === undefined) {
      return { error: USO };
    }
    const origen = leerOrigen(values.url);
    if (origen === null) {
      return { error: ["--url es la dirección de la app, sin ruta: https://app.ejemplo.com"] };
    }
    return sinCifrarFueraDeLocal(origen) ? { error: ["Sin https, la contraseña y la sesión viajarían a la vista."] } : { origen };
  } catch {
    return { error: USO };
  }
}

/** Todo lo que viene del servidor pasa por aquí antes de llegar a la pantalla. */
const limpiar = (texto: string): string => texto.replaceAll(CONTROL, "\uFFFD");

function describirError(error: unknown): string {
  const nombre = error instanceof Error ? error.name : "";
  if (nombre === "TimeoutError") {
    return "no ha contestado a tiempo";
  }
  return nombre === "AbortError" ? "interrumpida" : motivo(error);
}

interface OpcionesPedir {
  /** Cerrar sesiones no: se hace precisamente al interrumpir. */
  readonly interrumpible: boolean;
  readonly esperaMs?: number;
  /** Las peticiones que escribe la persona: para iniciar sesión está «entrar». */
  readonly rechazarLogin?: boolean;
}

/** La contestación, o null si no llegó (ya explicado). */
async function pedir(
  consola: Consola,
  [metodo, ruta, cuerpo]: readonly [Metodo, string, unknown],
  galletas: Galletas,
  { interrumpible, esperaMs, rechazarLogin = false }: OpcionesPedir,
): Promise<Contestacion | null> {
  const direccion = direccionDe(consola.origen, ruta);
  if (direccion === null) {
    consola.escribir(`La ruta ${ruta} se sale de la API.`);
    return null;
  }
  if (rechazarLogin && esInicioDeSesion(direccion)) {
    consola.escribir("Para iniciar sesión usa «entrar <nombre> <correo>»: así la contraseña no se escribe a la vista.");
    return null;
  }
  try {
    return await enviar(direccion, metodo, cuerpo, galletas, {
      ...(interrumpible ? { interrupcion: consola.entrada.interrupcion } : {}),
      ...(esperaMs === undefined ? {} : { esperaMs }),
    });
  } catch (error) {
    consola.escribir(`No se pudo enviar ${metodo} ${ruta}: ${describirError(error)}`);
    return null;
  }
}

function mostrarTexto(texto: string, escribir: Escribir): void {
  const json = leerJson(texto);
  if (json === null) {
    escribir(limpiar(texto.length > LIMITE_TEXTO ? `${texto.slice(0, LIMITE_TEXTO)}… (${texto.length - LIMITE_TEXTO} caracteres más)` : texto));
    return;
  }
  const lineas = JSON.stringify(json, null, 2).split("\n");
  lineas.slice(0, LIMITE_LINEAS).forEach((linea) => escribir(limpiar(linea)));
  if (lineas.length > LIMITE_LINEAS) {
    escribir(`… (${lineas.length - LIMITE_LINEAS} líneas más)`);
  }
}

function mostrar({ estado, textoEstado, esCanal, texto, truncada, ubicacion }: Contestacion, escribir: Escribir): void {
  escribir(limpiar(`${estado} ${textoEstado}`.trim()));
  if (ubicacion !== null) {
    escribir(`Redirige a ${limpiar(ubicacion)}`);
  }
  if (esCanal) {
    escribir("Es el canal de avisos en tiempo real: la consola no lo sigue.");
    return;
  }
  if (texto !== "") {
    mostrarTexto(texto, escribir);
  }
  if (truncada) {
    escribir(`(La respuesta pasa de ${MAXIMO_RESPUESTA / 1024 / 1024} MB: no se ha leído el resto.)`);
  }
}

function describirFallo({ estado, texto }: Contestacion): string {
  const fallo = esquemaFallo.safeParse(leerJson(texto)).data;
  return fallo === undefined ? `respondió ${estado}` : limpiar(`${estado} ${fallo.error.codigo} (${fallo.error.mensaje})`);
}

function describirEstado(texto: string): string {
  const datos = esquemaEntrada.safeParse(leerJson(texto)).data?.datos;
  if (datos === undefined) {
    return "";
  }
  return ` (${datos.estado === "activo" ? `rol ${datos.rol}` : ESTADOS[datos.estado]})`;
}

const sin = (sesiones: Sesiones, alias: string): Sesiones => new Map([...sesiones].filter(([nombre]) => nombre !== alias));
const con = (sesiones: Sesiones, alias: string, sesion: Sesion): Sesiones => new Map([...sesiones, [alias, sesion]]);

/** La sesión que tuviera con ese nombre viaja con el inicio de sesión: la API la deja sin valor, como en un navegador. */
async function entrar(consola: Consola, sesiones: Sesiones, alias: string, correo: string): Promise<Sesiones> {
  const contrasena = await consola.entrada.leerOculto(`Contraseña de ${correo}: `);
  if (!contrasena) {
    consola.escribir("Cancelado.");
    return sesiones;
  }
  const anterior = sesiones.get(alias)?.galletas ?? GALLETAS_VACIAS;
  const contestacion = await pedir(consola, ["POST", "/auth/login", { email: correo, contrasena }], anterior, { interrumpible: true });
  if (contestacion === null) {
    return sesiones;
  }
  if (contestacion.estado !== 200) {
    consola.escribir(`${alias} no ha entrado: ${describirFallo(contestacion)}`);
    return sesiones;
  }
  const galletas = aplicarCookies(anterior, contestacion.cookies);
  if (!tieneSesion(galletas)) {
    consola.escribir(`La API no ha dado la cookie de sesión de ${alias}, así que no se puede cerrar: caducará sola. ¿El proxy quita Set-Cookie?`);
    return sin(sesiones, alias);
  }
  consola.escribir(`${alias} ha entrado${describirEstado(contestacion.texto)}.`);
  return con(sesiones, alias, { correo, galletas });
}

async function peticion(consola: Consola, sesiones: Sesiones, orden: Extract<Orden, { tipo: "peticion" }>): Promise<Sesiones> {
  const { alias, metodo, ruta, cuerpo } = orden;
  const sesion = alias === null ? undefined : sesiones.get(alias);
  if (alias !== null && sesion === undefined) {
    consola.escribir(`«${alias}» no ha entrado: usa «entrar ${alias} <correo>».`);
    return sesiones;
  }
  const opciones = { interrumpible: true, rechazarLogin: true };
  const contestacion = await pedir(consola, [metodo, ruta, cuerpo], sesion?.galletas ?? GALLETAS_VACIAS, opciones);
  if (contestacion === null) {
    return sesiones;
  }
  mostrar(contestacion, consola.escribir);
  if (alias === null || sesion === undefined) {
    return sesiones;
  }
  const galletas = aplicarCookies(sesion.galletas, contestacion.cookies);
  if (tieneSesion(galletas)) {
    return con(sesiones, alias, { ...sesion, galletas });
  }
  consola.escribir(`La sesión de ${alias} se ha cerrado: para seguir, «entrar ${alias} <correo>».`);
  return sin(sesiones, alias);
}

/** Si la API la ha cerrado. Si no, ya está explicado por qué. */
async function cerrarSesion(consola: Consola, alias: string, { galletas }: Sesion): Promise<boolean> {
  const opciones = { interrumpible: false, esperaMs: ESPERA_CIERRE_MS };
  const contestacion = await pedir(consola, ["POST", "/auth/logout", undefined], galletas, opciones);
  if (contestacion !== null && contestacion.estado !== 200) {
    consola.escribir(`No se pudo cerrar la sesión de ${alias}: ${describirFallo(contestacion)}`);
  }
  return contestacion?.estado === 200;
}

async function salir(consola: Consola, sesiones: Sesiones, alias: string): Promise<Sesiones> {
  const sesion = sesiones.get(alias);
  if (sesion === undefined) {
    consola.escribir(`«${alias}» no ha entrado.`);
    return sesiones;
  }
  if (!(await cerrarSesion(consola, alias, sesion))) {
    consola.escribir(`La sesión de ${alias} sigue abierta: vuelve a probar con «salir ${alias}».`);
    return sesiones;
  }
  consola.escribir(`${alias} ha salido.`);
  return sin(sesiones, alias);
}

function quienes(sesiones: Sesiones, escribir: Escribir): void {
  if (sesiones.size === 0) {
    escribir("Nadie ha entrado todavía.");
    return;
  }
  const ancho = Math.max(...[...sesiones.keys()].map((alias) => alias.length));
  sesiones.forEach(({ correo }, alias) => escribir(`  ${alias.padEnd(ancho)}  ${correo}`));
}

async function atender(consola: Consola, sesiones: Sesiones, orden: Exclude<Orden, { tipo: "fin" }>): Promise<Sesiones> {
  switch (orden.tipo) {
    case "entrar":
      return entrar(consola, sesiones, orden.alias, orden.correo);
    case "peticion":
      return peticion(consola, sesiones, orden);
    case "salir":
      return salir(consola, sesiones, orden.alias);
    case "quienes":
      quienes(sesiones, consola.escribir);
      return sesiones;
    case "ayuda":
      AYUDA.forEach(consola.escribir);
      return sesiones;
    case "error":
      consola.escribir(orden.mensaje);
      return sesiones;
    case "nada":
      return sesiones;
  }
}

/** Cierra todas las sesiones a la vez: si no, seguirían valiendo en el servidor hasta caducar. */
async function terminar(consola: Consola, sesiones: Sesiones): Promise<number> {
  const cerradas = await Promise.all([...sesiones].map(async ([alias, sesion]) => [alias, await cerrarSesion(consola, alias, sesion)] as const));
  const abiertas = cerradas.filter(([, cerrada]) => !cerrada).map(([alias]) => alias);
  if (abiertas.length > 0) {
    consola.escribir(`Siguen abiertas hasta que caduquen: ${abiertas.join(", ")}.`);
    return SALIDA_FALLO;
  }
  if (sesiones.size > 0) {
    consola.escribir(`Sesiones cerradas: ${[...sesiones.keys()].join(", ")}.`);
  }
  return SALIDA_BIEN;
}

/** Pase lo que pase, al salir se cierran las sesiones abiertas. */
async function conversar(consola: Consola): Promise<number> {
  let sesiones: Sesiones = new Map();
  try {
    for (;;) {
      const linea = await consola.entrada.leerOrden();
      const orden = linea === null ? ({ tipo: "fin" } as const) : leerOrden(linea);
      if (orden.tipo === "fin") {
        return await terminar(consola, sesiones);
      }
      sesiones = await atender(consola, sesiones, orden);
    }
  } catch (error) {
    consola.escribir(`Error inesperado: ${mensaje(error)}`);
    await terminar(consola, sesiones);
    return SALIDA_FALLO;
  }
}

/** Si en esa dirección está la API. Si no, ya está explicado. */
async function respondeLaApi(consola: Consola): Promise<boolean> {
  const salud = await pedir(consola, ["GET", "/salud", undefined], GALLETAS_VACIAS, { interrumpible: true });
  if (salud === null) {
    return false;
  }
  if (esquemaSalud.safeParse(leerJson(salud.texto)).success) {
    return true;
  }
  consola.escribir(
    `La API no responde en ${consola.origen}${PREFIJO_API}/salud (respondió ${salud.estado}). ¿Es la dirección de la app y el proxy pasa ${PREFIJO_API} a la API?`,
  );
  return false;
}

/** El comando `consola`. Devuelve el código de salida. */
export async function ejecutar(
  argumentos: readonly string[],
  _entorno: Entorno,
  escribir: Escribir,
  abrirEntrada: () => Entrada | null = entradaDelProceso,
): Promise<number> {
  const opciones = leerOpciones(argumentos);
  if ("ayuda" in opciones) {
    USO.forEach(escribir);
    return SALIDA_BIEN;
  }
  if ("error" in opciones) {
    opciones.error.forEach(escribir);
    return SALIDA_USO;
  }
  const entrada = abrirEntrada();
  if (entrada === null) {
    escribir("La consola es interactiva: ábrela en una terminal.");
    return SALIDA_USO;
  }
  const consola: Consola = { origen: opciones.origen, entrada, escribir };
  try {
    escribir(`Consola de pruebas contra ${opciones.origen}${PREFIJO_API}`);
    if (!esLocal(opciones.origen)) {
      escribir("Es un servidor real: lo que envíes cambia sus datos de verdad.");
    }
    if (!(await respondeLaApi(consola))) {
      return SALIDA_FALLO;
    }
    escribir("Nada se guarda en disco y al terminar se cierran las sesiones. Escribe «ayuda» para ver las órdenes.");
    return await conversar(consola);
  } finally {
    entrada.cerrar();
  }
}

await lanzarSiEsElPrincipal(import.meta.url, ejecutar);
