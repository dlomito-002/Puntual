import { hash, verify } from "@node-rs/argon2";
import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";

/**
 * argon2id (el algoritmo por defecto de @node-rs/argon2) con los parámetros
 * mínimos recomendados por OWASP: 19 MiB, 2 iteraciones, 1 hilo.
 */
const OPCIONES = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

/** Contraseña cualquiera: su hash sirve para igualar tiempos cuando no hay cuenta. */
const CONTRASENA_FICTICIA = "carrousel-sin-cuenta";

@Injectable()
export class Contrasenas implements OnModuleInit {
  private readonly registro = new Logger(Contrasenas.name);
  private hashFicticio: Promise<string> | null = null;

  /** Se calcula al arrancar: el primer login de un correo inexistente no debe tardar más. */
  async onModuleInit(): Promise<void> {
    await this.ficticio();
  }

  hashear(contrasena: string): Promise<string> {
    return hash(contrasena, OPCIONES);
  }

  /**
   * A1: si no hay hash (correo inexistente o cuenta solo con Google) verifica
   * igualmente contra uno ficticio, para que el tiempo de respuesta no revele
   * si el correo existe.
   */
  async verificar(hashGuardado: string | null, contrasena: string): Promise<boolean> {
    if (!hashGuardado) {
      await this.comparar(await this.ficticio(), contrasena);
      return false;
    }
    return this.comparar(hashGuardado, contrasena);
  }

  private ficticio(): Promise<string> {
    this.hashFicticio ??= this.hashear(CONTRASENA_FICTICIA);
    return this.hashFicticio;
  }

  private async comparar(hashGuardado: string, contrasena: string): Promise<boolean> {
    try {
      return await verify(hashGuardado, contrasena);
    } catch (error) {
      // Un hash ilegible se trata como contraseña incorrecta, pero se registra.
      this.registro.error("Hash de contraseña ilegible", error instanceof Error ? error.message : String(error));
      return false;
    }
  }
}
