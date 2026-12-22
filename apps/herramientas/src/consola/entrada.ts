import { createInterface, type Interface } from "node:readline";
import { Writable } from "node:stream";

/** Lo que la consola lee del teclado. */
export interface Entrada {
  /** Null: la persona cerró la entrada (Control+D) o la interrumpió (Control+C). */
  leerOrden(): Promise<string | null>;
  /** Sin mostrar lo que se teclea y sin guardarlo en el historial. Null: no la escribió (Control+C o Control+D). */
  leerOculto(pregunta: string): Promise<string | null>;
  /** Salta con Control+C, aunque no se esté preguntando nada: corta la petición en curso y la consola termina. */
  readonly interrupcion: AbortSignal;
  cerrar(): void;
}

/** Solo en memoria: se pierde al salir. */
const MAXIMO_HISTORIAL = 100;
/** Una orden que lleva una contraseña escrita (cambiarla, restablecerla…) no se recuerda. */
const CON_CONTRASENA = /contrase(?:n|ñ)a/i;

/** Una pantalla que no muestra nada: readline repinta la línea al teclear y ahí iría la contraseña. */
const pantallaMuda = (): Writable => new Writable({ write: (_trozo, _codificacion, listo) => listo() });

/** La línea, o null si la interfaz se cierra antes. */
function preguntar(interfaz: Interface, indicador: string): Promise<string | null> {
  return new Promise((responder) => {
    const alCerrar = (): void => responder(null);
    interfaz.once("close", alCerrar);
    interfaz.question(indicador, (linea) => {
      interfaz.off("close", alCerrar);
      responder(linea);
    });
  });
}

/**
 * La contraseña se pide con una interfaz aparte, sin historial y con la pantalla muda. La de las órdenes
 * se cierra mientras tanto y se abre otra con el historial que tenía: así la flecha arriba nunca la recupera.
 */
export function crearEntrada(
  teclado: NodeJS.ReadableStream,
  pantalla: NodeJS.WritableStream,
  indicador: string,
): Entrada & { interrumpir(): void } {
  const control = new AbortController();
  let historial: readonly string[] = [];
  let ordenes: Interface | null = null;

  const cerrarOrdenes = (): void => {
    const abierta = ordenes;
    // Antes de cerrarla: así su «close» sabe que no lo ha pedido la persona.
    ordenes = null;
    abierta?.close();
  };
  const interrumpir = (): void => {
    control.abort();
    cerrarOrdenes();
  };
  const abrirOrdenes = (): Interface => {
    const interfaz = createInterface({
      input: teclado,
      output: pantalla,
      terminal: true,
      history: [...historial],
      historySize: MAXIMO_HISTORIAL,
      removeHistoryDuplicates: true,
    });
    interfaz.on("history", (lineas: readonly string[]) => (historial = lineas.filter((linea) => !CON_CONTRASENA.test(linea))));
    // Mientras corre una petición no hay pregunta pendiente, pero la terminal sigue en modo raw: Control+C llega aquí.
    interfaz.on("SIGINT", interrumpir);
    // Control+D en una línea vacía: readline la cierra sola.
    interfaz.on("close", () => ordenes === interfaz && interrumpir());
    return interfaz;
  };

  return {
    interrupcion: control.signal,
    interrumpir,
    async leerOrden() {
      if (control.signal.aborted) {
        return null;
      }
      ordenes ??= abrirOrdenes();
      const linea = await preguntar(ordenes, indicador);
      if (linea !== null && CON_CONTRASENA.test(linea)) {
        // La interfaz abierta la tiene en su historial: la siguiente se abre con el que no la tiene.
        cerrarOrdenes();
      }
      return linea;
    },
    async leerOculto(pregunta) {
      cerrarOrdenes();
      const oculta = createInterface({ input: teclado, output: pantallaMuda(), terminal: true, historySize: 0 });
      // Aquí Control+C solo deja de pedir la contraseña.
      oculta.on("SIGINT", () => oculta.close());
      pantalla.write(pregunta);
      const respuesta = await preguntar(oculta, "");
      oculta.close();
      pantalla.write("\n");
      return respuesta;
    },
    cerrar: cerrarOrdenes,
  };
}

/** Cerrar la terminal (SIGHUP) o pedirle que pare (SIGTERM) también cierra las sesiones. */
const SENALES = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * La del proceso, si es una terminal: sin ella no se puede pedir la contraseña sin que se vea.
 * Mientras no hay readline abierto (al iniciar o cerrar sesiones) Control+C llega como señal: el primero
 * termina como siempre, cerrando las sesiones; el segundo, si eso se atasca, mata el proceso.
 */
export function entradaDelProceso(): Entrada | null {
  if (!process.stdin.isTTY) {
    return null;
  }
  const entrada = crearEntrada(process.stdin, process.stdout, "carrousel> ");
  const alSenal = (): void => entrada.interrumpir();
  const soltar = (): void => SENALES.forEach((senal) => process.off(senal, alSenal));
  SENALES.forEach((senal) => process.on(senal, alSenal));
  entrada.interrupcion.addEventListener("abort", soltar, { once: true });
  return {
    leerOrden: entrada.leerOrden,
    leerOculto: entrada.leerOculto,
    interrupcion: entrada.interrupcion,
    cerrar() {
      soltar();
      entrada.cerrar();
    },
  };
}
