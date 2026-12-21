import type { ServerResponse } from "node:http";
import type { Aviso } from "@carrousel/esquemas";
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { z } from "zod";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { EscuchaCambios } from "./escucha-cambios.js";

/**
 * Evita que un proxy corte la conexión por callada (suelen esperar 60 s) y le
 * dice a la app que el canal sigue vivo: si deja de llegar, vuelve a conectar.
 */
const PULSO_MS = 25_000;
const PULSO = "event: pulso\ndata: .\n\n";
/** Varias pestañas y dispositivos caben; un script abriendo canales, no. */
export const CONEXIONES_POR_PERSONA = 10;
/** Sin leer tanto, el cliente ya no está: los avisos ocupan unos 50 bytes. */
const PENDIENTE_MAXIMO_BYTES = 16_384;
/** El navegador vuelve a conectar pasado este tiempo, repartido para que no lo hagan todos a la vez. */
const RECONEXION_MINIMA_MS = 2_000;
const RECONEXION_REPARTO_MS = 4_000;

const CABECERAS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store, no-transform",
  // nginx y compatibles: que no junten la respuesta antes de enviarla.
  "x-accel-buffering": "no",
};
const TODO: Aviso = { tema: "todo", propio: true };

const esquemaCambio = z.object({
  tema: z.enum(["altas", "centros", "empresa", "horarios", "jornadas", "parques", "personas", "solicitudes"]),
  /** Null: no es de una persona, sino de toda la empresa. */
  persona: z.uuid().nullable(),
  empresa: z.uuid(),
  /** En «personas», el centro en el que está o del que la trasladaron; en «parques», el centro afectado. */
  centro: z.uuid().optional(),
});
type Cambio = z.infer<typeof esquemaCambio>;

/** A quién preguntar por cada tema. */
function consultaDeLectores({ tema, persona, empresa, centro }: Cambio): [sql: string, parametros: unknown[]] {
  switch (tema) {
    case "altas":
      return ["SELECT id FROM app_lectores_de_alta($1, $2) AS id", [persona, empresa]];
    // Un centro movido cambia el alcance de toda una rama: se avisa a toda la empresa.
    case "centros":
    case "empresa":
      return ["SELECT id FROM app_lectores_de_empresa($1) AS id", [empresa]];
    case "parques":
      return ["SELECT id FROM app_lectores_de_centro($1) AS id", [centro]];
    case "personas":
      return ["SELECT id FROM app_lectores_de_perfil($1, $2) AS id", [persona, centro]];
    default:
      return ["SELECT id FROM app_lectores_de_persona($1) AS id", [persona]];
  }
}

interface Conexion {
  cuentaId: string;
  /** SHA-256 del token de sesión, en hexadecimal. */
  sesion: string;
  salida: ServerResponse;
}

function leerCambio(mensaje: string): Cambio | null {
  try {
    return esquemaCambio.safeParse(JSON.parse(mensaje)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * RNF-14: reparte los cambios de la base de datos entre las personas conectadas.
 * En cada cambio se pregunta quién puede leerlo con su perfil de ese momento (RP-05).
 */
@Injectable()
export class Avisos implements OnModuleInit, OnModuleDestroy {
  private readonly registro = new Logger(Avisos.name);
  // Estado interno del servicio. Set conserva el orden: la primera conexión es la más antigua.
  private readonly conexiones = new Set<Conexion>();
  /** Cambios por repartir. Los repetidos se juntan: el aviso sería el mismo. */
  private readonly pendientes = new Map<string, Cambio>();
  private readonly escucha: EscuchaCambios;
  private repartiendo = false;
  private cerrado = false;
  private reloj: NodeJS.Timeout | undefined;

  constructor(
    @Inject(BASE_DATOS) private readonly db: BaseDatos,
    @Inject(CONFIGURACION) configuracion: Configuracion,
  ) {
    this.escucha = new EscuchaCambios(configuracion.urlBaseDatos, {
      alCambiar: (mensaje) => this.anotar(mensaje),
      alRecuperar: () => this.avisarATodos(),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.escucha.iniciar();
    this.reloj = setInterval(() => void this.pulso(), PULSO_MS);
  }

  /** Antes de que el servidor HTTP se cierre: si no, esperaría a los canales abiertos. */
  async onModuleDestroy(): Promise<void> {
    this.cerrado = true;
    clearInterval(this.reloj);
    for (const conexion of this.conexiones) {
      conexion.salida.end();
    }
    await this.escucha.detener();
  }

  /** Deja abierta la respuesta como canal de avisos de esa sesión. */
  conectar(cuentaId: string, hashSesion: Buffer, salida: ServerResponse): void {
    // Sin esto, un fallo al escribir a quien ya se fue tumbaría el proceso.
    salida.on("error", () => salida.destroy());
    if (this.cerrado || salida.destroyed) {
      salida.destroy();
      return;
    }
    const conexion: Conexion = { cuentaId, sesion: hashSesion.toString("hex"), salida };
    salida.on("close", () => this.conexiones.delete(conexion));
    this.hacerSitio(cuentaId);
    this.conexiones.add(conexion);
    salida.writeHead(200, CABECERAS);
    salida.write(`retry: ${RECONEXION_MINIMA_MS + Math.floor(Math.random() * RECONEXION_REPARTO_MS)}\n\n`);
  }

  /** Mantiene vivos los canales y corta los de sesiones cerradas o caducadas (RNF-03). */
  async pulso(): Promise<void> {
    const revisadas = [...this.conexiones];
    const vigentes = await this.escucha.consultar<{ sesion: string }>(
      "SELECT encode(hash, 'hex') AS sesion FROM app_sesiones_vigentes($1) AS hash",
      [revisadas.map(({ sesion }) => Buffer.from(sesion, "hex"))],
    );
    const vivas = vigentes && new Set(vigentes.map(({ sesion }) => sesion));
    for (const conexion of revisadas) {
      if (vivas && !vivas.has(conexion.sesion)) {
        conexion.salida.end();
      } else {
        this.escribir(conexion, PULSO);
      }
    }
  }

  private hacerSitio(cuentaId: string): void {
    const suyas = [...this.conexiones].filter((conexion) => conexion.cuentaId === cuentaId);
    for (const antigua of suyas.slice(0, Math.max(0, suyas.length - CONEXIONES_POR_PERSONA + 1))) {
      // Se quita ya, sin esperar al cierre: la siguiente no debe volver a contarla.
      this.conexiones.delete(antigua);
      antigua.salida.end();
    }
  }

  private anotar(mensaje: string): void {
    const cambio = leerCambio(mensaje);
    if (!cambio) {
      this.registro.warn("Aviso de cambio con un formato desconocido");
      return;
    }
    if (this.conexiones.size > 0) {
      this.pendientes.set(mensaje, cambio);
      void this.repartir();
    }
  }

  /** De uno en uno y en orden. Nunca rechaza. */
  private async repartir(): Promise<void> {
    if (this.repartiendo) {
      return;
    }
    this.repartiendo = true;
    try {
      for (const [clave, cambio] of this.pendientes) {
        // Antes de consultar: si vuelve a cambiar mientras tanto, se avisa otra vez.
        this.pendientes.delete(clave);
        this.avisar(cambio, await this.lectoresDe(cambio));
      }
    } catch {
      this.registro.error("No se pudo saber a quién avisar de un cambio");
      this.pendientes.clear();
      this.avisarATodos();
    } finally {
      this.repartiendo = false;
    }
  }

  private lectoresDe(cambio: Cambio): Promise<Set<string>> {
    return this.db.enTransaccion(null, async (c) => {
      const { rows } = await c.query<{ id: string }>(...consultaDeLectores(cambio));
      return new Set(rows.map(({ id }) => id));
    });
  }

  private avisar({ tema, persona }: Cambio, lectores: Set<string>): void {
    for (const conexion of this.conexiones) {
      if (lectores.has(conexion.cuentaId)) {
        this.enviar(conexion, { tema, propio: conexion.cuentaId === persona });
      }
    }
  }

  /** Cuando pudieron perderse cambios. No revela nada: lo recibe cualquiera que esté conectado. */
  private avisarATodos(): void {
    for (const conexion of this.conexiones) {
      this.enviar(conexion, TODO);
    }
  }

  private enviar(conexion: Conexion, aviso: Aviso): void {
    this.escribir(conexion, `data: ${JSON.stringify(aviso)}\n\n`);
  }

  private escribir({ salida }: Conexion, texto: string): void {
    if (salida.writableEnded) {
      return;
    }
    if (salida.writableLength > PENDIENTE_MAXIMO_BYTES) {
      salida.destroy();
      return;
    }
    salida.write(texto);
  }
}
