import { randomUUID } from "node:crypto";
import { DIRECTORIO_MIGRACIONES } from "@carrousel/db";
import { type BaseDePruebas, levantarBaseDePruebas } from "@carrousel/db/pruebas";
import { readdir } from "node:fs/promises";
import { verify } from "@node-rs/argon2";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ejecutar } from "../../src/demo/cli.js";
import { CLAVE_DEMO, CODIGO_DEMO, USUARIO_API } from "../../src/demo/datos.js";
import { como, direccion } from "../bases.js";

describe("Comando db:demo", () => {
  /** Con su propio servidor: el usuario de la API que crea es de todo el servidor, y el verificador lo notaría. */
  let servidor: BaseDePruebas;
  const url = () => servidor.urlBaseDatos;
  const consultar = <T extends pg.QueryResultRow>(sql: string, parametros: unknown[] = []) =>
    como(url(), async (su) => (await su.query<T>(sql, parametros)).rows);

  async function lanzar(argumentos: string[] = [], DATABASE_URL: string | undefined = url()) {
    const lineas: string[] = [];
    const salida = await ejecutar(argumentos, { DATABASE_URL }, (linea) => lineas.push(linea));
    return { salida, texto: lineas.join("\n") };
  }

  beforeAll(async () => {
    servidor = await levantarBaseDePruebas();
  });
  afterAll(() => servidor?.detener());

  it("crea la empresa, sus personas y el usuario de la API, y dice cómo entrar", async () => {
    const { salida, texto } = await lanzar();
    expect(salida, texto).toBe(0);
    expect(texto).toContain(CODIGO_DEMO);
    expect(texto).toContain(CLAVE_DEMO);
    const personas = await consultar<{ email: string; rol: string; hash: string; verificado: boolean }>(
      `SELECT p.email, p.rol, c.contrasena_hash AS hash, c.email_verificado_en IS NOT NULL AS verificado
         FROM perfil p JOIN cuenta c ON c.id = p.id JOIN empresa e ON e.id = p.empresa_id WHERE e.codigo = $1 ORDER BY p.email`,
      [CODIGO_DEMO],
    );
    expect(personas.map(({ email, rol, verificado }) => ({ email, rol, verificado }))).toEqual([
      { email: "admin@demo.test", rol: "admin", verificado: true },
      { email: "empleado@demo.test", rol: "empleado", verificado: true },
      { email: "super@demo.test", rol: "superadmin", verificado: true },
    ]);
    for (const { email, hash } of personas) {
      expect(texto).toContain(email);
      expect(await verify(hash, CLAVE_DEMO)).toBe(true);
    }
  });

  it("RN-31: la jornada de ayer llega tarde y tiene horas extra por solicitar", async () => {
    const jornadas = await consultar("SELECT minutos_extra, incidencias, entrada_dentro_geocerca AS dentro FROM jornada_cumplimiento");
    expect(jornadas).toEqual([{ minutos_extra: 150, incidencias: [expect.objectContaining({ tipo: "llegada_tarde", minutos: 25 })], dentro: true }]);
  });

  it("la API puede conectarse con el usuario creado, que no se salta el RLS", async () => {
    const usuario = { nombre: USUARIO_API.nombre, clave: USUARIO_API.clave };
    const visibles = await como(direccion(url(), new URL(url()).pathname.slice(1), usuario), (api) => api.query("SELECT id FROM empresa"));
    expect(visibles.rowCount).toBe(0);
  });

  it("si la empresa ya existe no cambia nada", async () => {
    await consultar("UPDATE empresa SET nombre = 'Cambiada' WHERE codigo = $1", [CODIGO_DEMO]);
    expect(await lanzar()).toMatchObject({ salida: 0, texto: expect.stringContaining("ya existe") });
    expect(await consultar("SELECT nombre, (SELECT count(*)::int FROM perfil) AS personas FROM empresa")).toEqual([{ nombre: "Cambiada", personas: 3 }]);
  });

  it("se niega fuera de la propia máquina, también si el servidor va en ?host=", async () => {
    for (const remota of ["postgres://u:secreta@db.ejemplo.com/carrousel", "postgres://u:secreta@127.0.0.1/carrousel?host=db.ejemplo.com"]) {
      const { salida, texto } = await lanzar([], remota);
      expect(salida).toBe(2);
      expect(texto).toContain("solo funciona con una base de datos de esta máquina");
      expect(texto).not.toContain("secreta");
    }
  });

  it("RNF-12: en una base vacía aplica antes las migraciones", async () => {
    const vacia = direccion(url(), `vacia_${randomUUID().slice(0, 8)}`);
    await como(url(), (su) => su.query(`CREATE DATABASE ${new URL(vacia).pathname.slice(1)} TEMPLATE template0`));
    const { salida, texto } = await lanzar([], vacia);
    expect(salida, texto).toBe(0);
    const aplicadas = await como(vacia, (su) => su.query<{ n: number }>("SELECT count(*)::int AS n FROM pgmigrations"));
    expect(aplicadas.rows[0]?.n).toBe((await readdir(DIRECTORIO_MIGRACIONES)).length);
  });

  it("si no puede preparar la base, lo dice y no guarda nada", async () => {
    const { nombre, clave } = USUARIO_API;
    const { salida, texto } = await lanzar([], direccion(url(), new URL(url()).pathname.slice(1), { nombre, clave }));
    expect(salida).toBe(1);
    expect(texto).toContain("No se pudo preparar la base de datos");
    expect(texto).not.toContain(clave);
  });

  it("explica cómo se usa, y qué falla si la dirección no vale o nadie responde", async () => {
    expect(await lanzar(["--ayuda"])).toMatchObject({ salida: 0, texto: expect.stringContaining("Uso: pnpm db:demo") });
    expect(await lanzar(["--otra"])).toMatchObject({ salida: 2, texto: expect.stringContaining("Uso:") });
    expect(await lanzar([], "no es una url")).toMatchObject({ salida: 2, texto: expect.stringContaining("no es una dirección válida") });
    expect(await lanzar([], "postgres://u:c@127.0.0.1:1/nada")).toMatchObject({ salida: 1, texto: expect.stringContaining("No se pudo conectar") });
  });
});
