import { describe, expect, it } from "vitest";
import { LimitadorIntentos } from "../src/autenticacion/limitador-intentos.js";

describe("LimitadorIntentos (H2)", () => {
  it("bloquea al llegar al máximo de fallos dentro de la ventana", () => {
    const limitador = new LimitadorIntentos(2, 1000, () => 0);
    limitador.registrarFallo("a");
    expect(limitador.estaBloqueada("a")).toBe(false);
    limitador.registrarFallo("a");
    expect(limitador.estaBloqueada("a")).toBe(true);
    expect(limitador.estaBloqueada("b")).toBe(false);
  });

  it("desbloquea cuando pasa la ventana desde el primer fallo", () => {
    let ahora = 0;
    const limitador = new LimitadorIntentos(1, 1000, () => ahora);
    limitador.registrarFallo("a");
    expect(limitador.estaBloqueada("a")).toBe(true);
    ahora = 1000;
    expect(limitador.estaBloqueada("a")).toBe(false);
  });

  it("reiniciar borra los fallos", () => {
    const limitador = new LimitadorIntentos(1, 1000, () => 0);
    limitador.registrarFallo("a");
    limitador.reiniciar("a");
    expect(limitador.estaBloqueada("a")).toBe(false);
  });

  it("acota la memoria descartando las claves más antiguas", () => {
    const limitador = new LimitadorIntentos(1, 60_000, () => 0);
    for (let i = 0; i <= 100_000; i++) {
      limitador.registrarFallo(`c${i}`);
    }
    expect(limitador.estaBloqueada("c0")).toBe(false);
    expect(limitador.estaBloqueada("c100000")).toBe(true);
  });

  it("un intento devuelto deja de contar, sin bajar de cero", () => {
    const limitador = new LimitadorIntentos(1);
    limitador.descontar("a");
    limitador.registrarFallo("a");
    expect(limitador.estaBloqueada("a")).toBe(true);
    limitador.descontar("a");
    limitador.descontar("a");
    expect(limitador.estaBloqueada("a")).toBe(false);
    limitador.registrarFallo("a");
    expect(limitador.estaBloqueada("a")).toBe(true);
  });
});
