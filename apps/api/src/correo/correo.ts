/** Un correo de texto plano del sistema (sin HTML: nada que escapar ni inyectar). */
export interface MensajeCorreo {
  de: string;
  para: string;
  asunto: string;
  texto: string;
}

/** Envía un mensaje. SMTP en producción; las pruebas lo sustituyen. */
export interface TransporteCorreo {
  enviar(mensaje: MensajeCorreo): Promise<void>;
}

export const TRANSPORTE_CORREO = Symbol("TRANSPORTE_CORREO");
