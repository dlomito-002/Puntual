import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCentro, crearCuenta, crearEmpresa, crearParque, crearPerfil, crearPuesto, sufijo } from "../apoyo.js";

const violaCheck = { code: "23514" };
const violaUnico = { code: "23505" };

describe("Doc 02: validaciones de las entidades de organización", () => {
  let c: pg.Client;
  let empresa: string;
  let centro: string;

  beforeAll(async () => {
    c = await conectar();
    empresa = (await crearEmpresa(c)).id;
    centro = (await crearCentro(c, empresa)).id;
  });

  afterAll(async () => {
    await c.end();
  });

  describe("Empresa", () => {
    it("aplica los valores por defecto", async () => {
      const { rows } = await c.query(
        "SELECT activa, zona_horaria, gps_precision_maxima_metros FROM empresa WHERE id = $1",
        [empresa],
      );
      expect(rows[0]).toEqual({ activa: true, zona_horaria: "America/Guatemala", gps_precision_maxima_metros: 100 });
    });

    it("rechaza una zona horaria IANA inválida", async () => {
      await expect(crearEmpresa(c, { zona_horaria: "Marte/Olympus" })).rejects.toMatchObject(violaCheck);
    });

    it("acepta otra zona horaria IANA válida", async () => {
      await expect(crearEmpresa(c, { zona_horaria: "America/Mexico_City" })).resolves.toBeTruthy();
    });

    it.each([9, 1001])("rechaza un umbral de GPS de %i m", async (metros) => {
      await expect(crearEmpresa(c, { gps_precision_maxima_metros: metros })).rejects.toMatchObject(violaCheck);
    });

    it("el código es único sin distinguir mayúsculas", async () => {
      const codigo = `dup-${sufijo()}`;
      await crearEmpresa(c, { codigo });
      await expect(crearEmpresa(c, { codigo: codigo.toUpperCase() })).rejects.toMatchObject(violaUnico);
    });

    it("rechaza un nombre vacío", async () => {
      await expect(crearEmpresa(c, { nombre: "   " })).rejects.toMatchObject(violaCheck);
    });
  });

  describe("Parque", () => {
    it.each([
      ["latitud", 90.1],
      ["latitud", -90.1],
      ["longitud", 180.1],
      ["longitud", -180.1],
      ["radio_metros", 0],
      ["radio_metros", 10_001],
    ])("rechaza %s = %d", async (campo, valor) => {
      await expect(crearParque(c, empresa, centro, { [campo]: valor })).rejects.toMatchObject(violaCheck);
    });

    it("radio de 100 m y activo por defecto", async () => {
      const parque = await crearParque(c, empresa, centro);
      const { rows } = await c.query("SELECT radio_metros, activo FROM parque WHERE id = $1", [parque.id]);
      expect(rows[0]).toEqual({ radio_metros: 100, activo: true });
    });
  });

  describe("Puesto", () => {
    it.each([["vacío", " "], ["de más de 120 caracteres", "x".repeat(121)]])(
      "rechaza un nombre %s",
      async (_caso, nombre) => {
        await expect(crearPuesto(c, empresa, { nombre })).rejects.toMatchObject(violaCheck);
      },
    );

    it("el nombre es único por empresa", async () => {
      await crearPuesto(c, empresa, { nombre: "Jardinero" });
      await expect(crearPuesto(c, empresa, { nombre: "JARDINERO" })).rejects.toMatchObject(violaUnico);
    });
  });

  describe("Perfil", () => {
    it("rechaza un rol distinto de empleado, admin o superadmin", async () => {
      await expect(crearPerfil(c, empresa, centro, { rol: "dueño" })).rejects.toMatchObject(violaCheck);
    });

    it.each([["vacío", "  "], ["de más de 160 caracteres", "n".repeat(161)]])(
      "rechaza un nombre completo %s",
      async (_caso, nombre) => {
        await expect(crearPerfil(c, empresa, centro, { nombre_completo: nombre })).rejects.toMatchObject(violaCheck);
      },
    );

    it("el correo es único sin distinguir mayúsculas", async () => {
      const email = `unico-${sufijo()}@ejemplo.test`;
      await crearPerfil(c, empresa, centro, { email });
      const otraCuenta = (await crearCuenta(c)).id;
      await expect(
        crearPerfil(c, empresa, centro, { id: otraCuenta, email: email.toUpperCase() }),
      ).rejects.toMatchObject(violaUnico);
    });

    it("RN-09: no se puede borrar un centro con personas asignadas", async () => {
      const otroCentro = (await crearCentro(c, empresa)).id;
      await crearPerfil(c, empresa, otroCentro);
      await expect(c.query("DELETE FROM centro_costo WHERE id = $1", [otroCentro])).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  describe("RNF-10: auditoría", () => {
    it("registra la creación y quién modificó por última vez", async () => {
      const autor = randomUUID();
      const puesto = await crearPuesto(c, empresa);
      const { rows: antes } = await c.query("SELECT creado_en, actualizado_en FROM puesto WHERE id = $1", [puesto.id]);

      await c.query("BEGIN");
      await c.query("SELECT set_config('app.usuario_id', $1, true)", [autor]);
      await c.query("UPDATE puesto SET descripcion = 'cambio' WHERE id = $1", [puesto.id]);
      await c.query("COMMIT");

      const { rows: despues } = await c.query(
        "SELECT creado_en, actualizado_en, actualizado_por FROM puesto WHERE id = $1",
        [puesto.id],
      );
      expect(despues[0].creado_en).toEqual(antes[0].creado_en);
      expect(despues[0].actualizado_en.getTime()).toBeGreaterThan(antes[0].actualizado_en.getTime());
      expect(despues[0].actualizado_por).toBe(autor);
    });

    it("el cliente no puede falsear los campos de auditoría", async () => {
      const falso = randomUUID();
      const puesto = await crearPuesto(c, empresa, {
        creado_en: "2000-01-01T00:00:00Z",
        actualizado_por: falso,
      });
      const { rows } = await c.query("SELECT creado_en, actualizado_por FROM puesto WHERE id = $1", [puesto.id]);
      expect(rows[0].creado_en.getUTCFullYear()).toBeGreaterThan(2000);
      expect(rows[0].actualizado_por).toBeNull();
    });
  });
});
