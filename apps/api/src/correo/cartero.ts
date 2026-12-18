import { Inject, Injectable, Logger } from "@nestjs/common";
import { type MensajeCorreo, TRANSPORTE_CORREO, type TransporteCorreo } from "./correo.js";

/** Tareas de correo en curso como máximo; las que sobran se descartan (la petición ya respondió). */
export const ENVIOS_SIMULTANEOS_MAXIMOS = 100;

/** Prepara un correo (consultas incluidas) o devuelve null si no hay nada que enviar. */
export type PrepararCorreo = () => Promise<MensajeCorreo | null>;

/** Código de error estable (p. ej. ECONNECTION de nodemailer): nunca el texto, que suele llevar direcciones. */
const codigoDe = (error: unknown): string => {
  const codigo = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof codigo === "string" ? codigo : "desconocido";
};

/**
 * Prepara y envía correos sin hacer esperar a la petición: así ni la respuesta
 * ni su duración revelan si se envió algo (p. ej. si un correo tiene cuenta).
 * Los fallos se registran sin destinatario ni contenido (puede llevar un token).
 */
@Injectable()
export class Cartero {
  private readonly registro = new Logger("Cartero");
  // Estado interno del servicio: un Set mutable evita copiar en cada envío (M5).
  private readonly pendientes = new Set<Promise<boolean>>();

  constructor(@Inject(TRANSPORTE_CORREO) private readonly transporte: TransporteCorreo) {}

  enviarEnSegundoPlano(preparar: PrepararCorreo): void {
    void this.encolar(preparar);
  }

  /** Envía y espera: para cuando quien lo pide debe saber si el correo salió. */
  enviar(mensaje: MensajeCorreo): Promise<boolean> {
    return this.encolar(() => Promise.resolve(mensaje));
  }

  private encolar(preparar: PrepararCorreo): Promise<boolean> {
    if (this.pendientes.size >= ENVIOS_SIMULTANEOS_MAXIMOS) {
      this.registro.warn("Correo descartado: demasiados envíos en curso");
      return Promise.resolve(false);
    }
    const envio = this.preparaYEnvia(preparar).finally(() => {
      this.pendientes.delete(envio);
    });
    this.pendientes.add(envio);
    return envio;
  }

  /** Espera a los envíos en curso (al apagar la API y en las pruebas). */
  async vaciar(): Promise<void> {
    await Promise.all([...this.pendientes]);
  }

  /** Nunca rechaza: devuelve si terminó sin errores. */
  private async preparaYEnvia(preparar: PrepararCorreo): Promise<boolean> {
    try {
      const mensaje = await preparar();
      if (mensaje) {
        await this.transporte.enviar(mensaje);
      }
      return true;
    } catch (error) {
      this.registro.error(`No se pudo enviar un correo (código ${codigoDe(error)})`);
      return false;
    }
  }
}
