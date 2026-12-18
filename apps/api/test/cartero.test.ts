import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cartero, ENVIOS_SIMULTANEOS_MAXIMOS } from "../src/correo/cartero.js";
import type { MensajeCorreo, TransporteCorreo } from "../src/correo/correo.js";
import { exigeStartTls } from "../src/correo/smtp.js";

const MENSAJE: MensajeCorreo = { de: "a@carrousel.test", para: "b@ejemplo.test", asunto: "Hola", texto: "Texto" };

/** Transporte cuyos envíos quedan colgados hasta liberarlos (SMTP lento). */
function transporteColgado(): TransporteCorreo & { enviados: number; liberar: () => void } {
  const esperas: (() => void)[] = [];
  return {
    enviados: 0,
    enviar() {
      this.enviados += 1;
      return new Promise<void>((resolver) => esperas.push(resolver));
    },
    liberar: () => esperas.forEach((resolver) => resolver()),
  };
}

describe("Cartero: envío de correos en segundo plano", () => {
  afterEach(() => vi.restoreAllMocks());

  it("no envía nada si la preparación devuelve null (el correo no tiene cuenta)", async () => {
    const enviar = vi.fn(() => Promise.resolve());
    const cartero = new Cartero({ enviar });
    cartero.enviarEnSegundoPlano(() => Promise.resolve(null));
    await cartero.vaciar();
    expect(enviar).not.toHaveBeenCalled();
  });

  it("registra un fallo al preparar (p. ej. la base de datos) sin detalles del error", async () => {
    const registro = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const cartero = new Cartero({ enviar: () => Promise.resolve() });
    cartero.enviarEnSegundoPlano(() => Promise.reject(new Error("fallo con b@ejemplo.test")));
    await cartero.vaciar();
    expect(registro).toHaveBeenCalledWith("No se pudo enviar un correo (código desconocido)");
  });

  it(`descarta lo que pase de ${ENVIOS_SIMULTANEOS_MAXIMOS} envíos en curso (SMTP colgado)`, async () => {
    const aviso = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const transporte = transporteColgado();
    const cartero = new Cartero(transporte);

    for (let i = 0; i <= ENVIOS_SIMULTANEOS_MAXIMOS; i += 1) {
      cartero.enviarEnSegundoPlano(() => Promise.resolve(MENSAJE));
    }
    await new Promise((resolver) => setImmediate(resolver));

    expect(transporte.enviados).toBe(ENVIOS_SIMULTANEOS_MAXIMOS);
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(await cartero.enviar(MENSAJE)).toBe(false);
    transporte.liberar();
    await cartero.vaciar();

    cartero.enviarEnSegundoPlano(() => Promise.resolve(MENSAJE));
    await new Promise((resolver) => setImmediate(resolver));
    expect(transporte.enviados).toBe(ENVIOS_SIMULTANEOS_MAXIMOS + 1);
    transporte.liberar();
    await cartero.vaciar();
  });
});

describe("SMTP: cifrado obligatorio fuera de la máquina local (M3)", () => {
  it.each([
    ["smtp://smtp.proveedor.test:587", true],
    ["smtp://usuario:clave@smtp.proveedor.test", true],
    ["smtps://smtp.proveedor.test:465", false],
    ["smtp://127.0.0.1:1025", false],
    ["smtp://localhost:1025", false],
  ])("%s exige STARTTLS: %s", (url, exige) => {
    expect(exigeStartTls(url)).toBe(exige);
  });
});
