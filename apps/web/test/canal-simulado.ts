import type { Aviso } from "@carrousel/esquemas";

/** Sustituye a EventSource: la prueba hace de servidor. */
export class CanalSimulado {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static creados: CanalSimulado[] = [];

  readonly url: string;
  readyState = CanalSimulado.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((evento: { data: string }) => void) | null = null;
  private alPulso: () => void = () => undefined;

  constructor(url: string) {
    this.url = url;
    CanalSimulado.creados = [...CanalSimulado.creados, this];
  }

  addEventListener(nombre: string, oyente: () => void): void {
    if (nombre === "pulso") {
      this.alPulso = oyente;
    }
  }
  close(): void {
    this.readyState = CanalSimulado.CLOSED;
  }

  conectar(): void {
    this.readyState = CanalSimulado.OPEN;
    this.onopen?.();
  }
  /** Se corta la red: el navegador volverá a conectar solo. */
  cortar(): void {
    this.readyState = CanalSimulado.CONNECTING;
    this.onerror?.();
  }
  /** El servidor contesta con un error: el navegador desiste. */
  rechazar(): void {
    this.readyState = CanalSimulado.CLOSED;
    this.onerror?.();
  }
  pulso(): void {
    this.alPulso();
  }
  avisar(aviso: Aviso): void {
    this.enviar(JSON.stringify(aviso));
  }
  enviar(data: string): void {
    this.onmessage?.({ data });
  }
}

export const canalesAbiertos = (): CanalSimulado[] =>
  CanalSimulado.creados.filter((canal) => canal.readyState !== CanalSimulado.CLOSED);

export function canalAbierto(): CanalSimulado {
  const [canal, ...otros] = canalesAbiertos();
  if (!canal || otros.length > 0) {
    throw new Error(`se esperaba un canal abierto y hay ${canalesAbiertos().length}`);
  }
  return canal;
}
