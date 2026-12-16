import { randomBytes } from "node:crypto";
import { describe, expect, inject, it } from "vitest";
import { hashDelToken } from "../src/autenticacion/token-sesion.js";
import { BaseDatos } from "../src/base-datos/base-datos.js";

describe("hashDelToken", () => {
  it("acepta un token de 32 bytes en base64url y devuelve su SHA-256", () => {
    expect(hashDelToken(randomBytes(32).toString("base64url"))?.length).toBe(32);
  });

  it.each([
    ["demasiado corto", randomBytes(16).toString("base64url")],
    ["con caracteres no permitidos", "abc+/="],
    ["vacío", ""],
  ])("rechaza un token %s", (_caso, valor) => {
    expect(hashDelToken(valor)).toBeNull();
  });
});

describe("BaseDatos.enTransaccion", () => {
  it("deshace la transacción y propaga el error si la acción falla", async () => {
    const db = new BaseDatos(inject("urlApp"));
    try {
      await expect(
        db.enTransaccion(null, async () => {
          throw new Error("fallo de la acción");
        }),
      ).rejects.toThrow("fallo de la acción");
      // La conexión vuelve al pool en buen estado.
      await expect(db.enTransaccion(null, async (c) => (await c.query("SELECT 1 AS uno")).rows[0])).resolves.toEqual({
        uno: 1,
      });
    } finally {
      await db.cerrar();
    }
  });
});
