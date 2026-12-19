/**
 * Fallos de login seguidos por cuenta (H2): complementa el límite por IP, que
 * no protege a una víctima concreta frente a un ataque desde muchas IP.
 * En memoria y por proceso (sin Redis por decisión del proyecto): con varias
 * réplicas, cada una cuenta por separado.
 */
export const LIMITADOR_INTENTOS = Symbol("LIMITADOR_INTENTOS");
/** Enlaces de recuperación pedidos por correo (A3): evita bombardear un buzón. */
export const LIMITADOR_RECUPERACION = Symbol("LIMITADOR_RECUPERACION");
/** Enlaces por correo y ventana. */
export const ENLACES_RECUPERACION_POR_VENTANA = 3;
/** Invitaciones enviadas (C3), por destinatario y por admin: evita usar la API para enviar correo masivo. */
export const LIMITADOR_INVITACIONES_CORREO = Symbol("LIMITADOR_INVITACIONES_CORREO");
export const LIMITADOR_INVITACIONES_ADMIN = Symbol("LIMITADOR_INVITACIONES_ADMIN");
export const INVITACIONES_POR_CORREO = 3;
export const INVITACIONES_POR_ADMIN = 100;

/** Enlaces para confirmar el correo, por cuenta (A2). Por día: quien registra un correo ajeno podría bombardearlo. */
export const LIMITADOR_VERIFICACION = Symbol("LIMITADOR_VERIFICACION");
export const ENLACES_VERIFICACION_POR_DIA = 5;
/** Códigos de empresa que no valen, por cuenta (A4): evita tantear cuáles existen. */
export const LIMITADOR_CODIGOS_EMPRESA = Symbol("LIMITADOR_CODIGOS_EMPRESA");
export const CODIGOS_EMPRESA_FALLIDOS = 10;

/** Entradas por persona (B2): las jornadas no se borran, así que un script no debe llenar el historial. La salida no se limita. */
export const LIMITADOR_ENTRADAS = Symbol("LIMITADOR_ENTRADAS");
export const ENTRADAS_POR_VENTANA = 10;

/** Solicitudes de horas extras por persona (B3): tampoco se borran, y llenarían la bandeja del admin. */
export const LIMITADOR_SOLICITUDES = Symbol("LIMITADOR_SOLICITUDES");
export const SOLICITUDES_POR_VENTANA = 20;

/** Ventana de bloqueo tras agotar los intentos. */
export const VENTANA_BLOQUEO_MS = 15 * 60 * 1000;
export const VENTANA_VERIFICACION_MS = 24 * 60 * 60 * 1000;
/** Tope de claves en memoria, para que un ataque con correos aleatorios no la agote. */
const CLAVES_MAXIMAS = 100_000;

interface Registro {
  fallos: number;
  desde: number;
}

export class LimitadorIntentos {
  private readonly registros = new Map<string, Registro>();

  constructor(
    private readonly maximo: number,
    private readonly ventanaMs: number = VENTANA_BLOQUEO_MS,
    private readonly ahora: () => number = Date.now,
  ) {}

  estaBloqueada(clave: string): boolean {
    const registro = this.vigente(clave);
    return registro !== undefined && registro.fallos >= this.maximo;
  }

  registrarFallo(clave: string): void {
    const registro = this.vigente(clave);
    this.registros.delete(clave);
    this.registros.set(clave, { fallos: (registro?.fallos ?? 0) + 1, desde: registro?.desde ?? this.ahora() });
    this.acotar();
  }

  /** Devuelve un intento reservado que al final no cuenta. */
  descontar(clave: string): void {
    const registro = this.vigente(clave);
    if (registro && registro.fallos > 0) {
      this.registros.set(clave, { ...registro, fallos: registro.fallos - 1 });
    }
  }

  reiniciar(clave: string): void {
    this.registros.delete(clave);
  }

  private vigente(clave: string): Registro | undefined {
    const registro = this.registros.get(clave);
    if (registro && this.ahora() - registro.desde >= this.ventanaMs) {
      this.registros.delete(clave);
      return undefined;
    }
    return registro;
  }

  /** Map conserva el orden de inserción: se descartan primero las claves más antiguas. */
  private acotar(): void {
    for (const clave of this.registros.keys()) {
      if (this.registros.size <= CLAVES_MAXIMAS) {
        return;
      }
      this.registros.delete(clave);
    }
  }
}
