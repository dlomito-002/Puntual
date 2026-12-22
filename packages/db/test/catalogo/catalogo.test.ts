import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { type Catalogo, CATALOGO_ESPERADO, leerCatalogo } from "../../src/catalogo.js";
import { migrar } from "../../src/migrar.js";

/** `pnpm --filter @carrousel/db esquema:actualizar` las vuelve a escribir. */
const FOTO = "../../esquema-esperado.json";
const FOTO_RESTAURADA = "../../esquema-restaurado.json";
const enJson = (valor: unknown): string => `${JSON.stringify(valor, null, 2)}\n`;

const enBase = (url: string, base: string): string => {
  const direccion = new URL(url);
  direccion.pathname = `/${base}`;
  return direccion.toString();
};
const como = async <T>(url: string, accion: (cliente: pg.Client) => Promise<T>): Promise<T> => {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    return await accion(cliente);
  } finally {
    await cliente.end();
  }
};

/** Con el servidor configurado de otra forma. */
async function conOtrosAjustes(cliente: pg.Client): Promise<Catalogo> {
  await cliente.query("SET search_path = pg_catalog; SET timezone = 'Asia/Tokyo'; SET intervalstyle = 'iso_8601'; SET quote_all_identifiers = on; SET datestyle = 'SQL, DMY'");
  return leerCatalogo(cliente);
}

/** Lo que cambió de una foto a otra: `clase nombre` → la definición nueva, o null si ya no está. */
function cambios(antes: Catalogo, despues: Catalogo): Record<string, string | null> {
  const plano = (catalogo: Catalogo) =>
    new Map(Object.entries(catalogo).flatMap(([clase, cosas]) => Object.entries(cosas).map(([nombre, valor]) => [`${clase} ${nombre}`, valor] as const)));
  const [a, b] = [plano(antes), plano(despues)];
  return Object.fromEntries([...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).map((k) => [k, b.get(k) ?? null]));
}

describe("Foto del esquema: lo que el verificador espera encontrar (docs/04, E)", () => {
  // Una base vacía, sin las extensiones que la imagen de pruebas trae puestas.
  const base = `foto_${randomUUID().slice(0, 8)}`;
  const urlDuenio = enBase(inject("urlBaseDatos"), base);
  const urlApp = enBase(inject("urlApp"), base);
  const administrar = (sql: string) => como(inject("urlBaseDatos"), (su) => su.query(sql));

  /** Una copia de seguridad restaurada en una base nueva, como se haría en el servidor. */
  async function restaurar(origen: string): Promise<string> {
    const copia = `${origen}_r`;
    await administrar(`CREATE DATABASE ${copia} TEMPLATE template0`);
    const { username } = new URL(urlDuenio);
    const tuberia = `set -o pipefail; pg_dump -U ${username} ${origen} | psql -q -U ${username} -v ON_ERROR_STOP=1 ${copia}`;
    await promisify(execFile)("docker", ["exec", inject("contenedor"), "bash", "-c", tuberia]);
    return copia;
  }

  beforeAll(async () => {
    await administrar(`CREATE DATABASE ${base} TEMPLATE template0`);
    await migrar(urlDuenio);
  });
  afterAll(async () => {
    for (const nombre of [base, `${base}_r`, `${base}_r_r`]) {
      await administrar(`DROP DATABASE IF EXISTS ${nombre} WITH (FORCE)`);
    }
  });

  it("RNF-12: esquema-esperado.json es lo que dejan las migraciones", async () => {
    await expect(enJson(await como(urlDuenio, leerCatalogo))).toMatchFileSnapshot(FOTO);
  });

  it("RNF-12: esquema-restaurado.json es lo que cambia de forma al restaurar una copia, y no cambia más", async () => {
    const original = await como(urlDuenio, leerCatalogo);
    const copia = await restaurar(base);
    const restaurada = await como(enBase(inject("urlBaseDatos"), copia), leerCatalogo);
    const variantes = Object.fromEntries(
      Object.entries(restaurada)
        .map(([clase, cosas]) => [clase, Object.fromEntries(Object.entries(cosas).filter(([nombre, valor]) => original[clase as keyof Catalogo][nombre] !== valor))] as const)
        .filter(([, cosas]) => Object.keys(cosas).length > 0),
    );
    await expect(enJson(variantes)).toMatchFileSnapshot(FOTO_RESTAURADA);
    // No aparece ni desaparece nada: solo se escribe de otra forma.
    expect(Object.entries(restaurada).map(([clase, cosas]) => [clase, Object.keys(cosas)])).toEqual(
      Object.entries(original).map(([clase, cosas]) => [clase, Object.keys(cosas)]),
    );
    expect(await como(enBase(inject("urlBaseDatos"), await restaurar(copia)), leerCatalogo)).toEqual(restaurada);
  });

  it("el usuario de la API lee lo mismo que el de las migraciones, sin permisos de más", async () => {
    expect(await como(urlApp, leerCatalogo)).toEqual(await como(urlDuenio, leerCatalogo));
  });

  it("no incluye lo que traen las extensiones", () => {
    expect(Object.keys(CATALOGO_ESPERADO.extensiones)).toEqual(["btree_gist", "citext", "ltree", "postgis"]);
    expect(Object.keys(CATALOGO_ESPERADO.tablas)).not.toContain("spatial_ref_sys");
    expect(Object.keys(CATALOGO_ESPERADO.funciones).filter((nombre) => /^(st_|_st|geometry|citext|ltree|gbt)/.test(nombre))).toEqual([]);
  });

  it("RP-01: toda función SECURITY DEFINER fija su search_path y nadie la ejecuta sin permiso expreso", () => {
    const definer = Object.entries(CATALOGO_ESPERADO.funciones).filter(([, definicion]) => definicion.includes("SECURITY DEFINER"));
    expect(definer.length).toBeGreaterThan(0);
    expect(definer.filter(([, definicion]) => !definicion.includes("SET search_path=public, pg_temp"))).toEqual([]);
    expect(definer.filter(([nombre]) => `EXECUTE en ${nombre} para PUBLIC` in CATALOGO_ESPERADO.permisos)).toEqual([]);
  });

  it("da igual con qué ajustes esté el servidor: la foto sale igual", async () => {
    expect(await como(urlDuenio, conOtrosAjustes)).toEqual(CATALOGO_ESPERADO);
  });

  it("solo lee, y deja la conexión como estaba", async () => {
    await como(urlDuenio, async (cliente) => {
      const consultas = vi.spyOn(cliente, "query");
      await conOtrosAjustes(cliente);
      expect(consultas.mock.calls.map(([sql]) => String(sql)).filter((sql) => /^BEGIN/.test(sql))).toEqual([expect.stringContaining("READ ONLY")]);
      expect((await cliente.query("SHOW timezone")).rows).toEqual([{ TimeZone: "Asia/Tokyo" }]);
    });
  });

  it("nota cada cambio hecho a mano, sobre todo los que abren permisos", async () => {
    const despues = await como(urlDuenio, async (su) => {
      await su.query(`
        ALTER TABLE perfil NO FORCE ROW LEVEL SECURITY;
        ALTER TABLE parque DISABLE ROW LEVEL SECURITY;
        ALTER TABLE puesto ADD COLUMN sobra int NOT NULL DEFAULT 7;
        ALTER TABLE puesto ADD COLUMN desde timestamptz DEFAULT '2026-01-01 12:00+00';
        ALTER TABLE parque DROP COLUMN direccion;
        ALTER TABLE sesion SET UNLOGGED;
        ALTER TABLE puesto ALTER COLUMN nombre TYPE citext COLLATE "C";
        ALTER TABLE puesto ENABLE ALWAYS TRIGGER puesto_00_auditoria;
        CREATE RULE sin_horarios AS ON INSERT TO horario DO INSTEAD NOTHING;
        CREATE POLICY colada ON horario FOR INSERT TO carrousel_app WITH CHECK (true);
        CREATE TYPE estado_suelto AS ENUM ('uno');
        CREATE AGGREGATE suma_suelta (int) (SFUNC = int4pl, STYPE = int);
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO carrousel_app;
        ALTER TABLE horario DISABLE TRIGGER ALL;
        ALTER POLICY empresa_leer ON empresa USING (true);
        ALTER POLICY perfil_leer ON perfil TO PUBLIC;
        ALTER FUNCTION app_contexto() SECURITY INVOKER;
        ALTER FUNCTION app_es_superadmin() RESET search_path;
        GRANT EXECUTE ON FUNCTION app_personas_en_alcance() TO PUBLIC;
        GRANT UPDATE (rol) ON perfil TO carrousel_app;
        GRANT DELETE ON jornada TO carrousel_app WITH GRANT OPTION;
        REVOKE SELECT ON empresa FROM carrousel_app;
        GRANT CREATE ON SCHEMA public TO carrousel_app;
        GRANT SELECT ON pgmigrations TO pg_monitor;
        ALTER VIEW jornada_cumplimiento RESET (security_invoker);
        CREATE INDEX a_mano ON jornada (entrada_en);
        CREATE FUNCTION intrusa() RETURNS int LANGUAGE sql AS 'SELECT 1';
        CREATE MATERIALIZED VIEW copia AS SELECT 1 AS uno;
      `);
      const visto = await leerCatalogo(su);
      expect(await conOtrosAjustes(su)).toEqual(visto);
      return visto;
    });
    const duenio = new URL(urlDuenio).username;
    const vistos = cambios(CATALOGO_ESPERADO, despues);
    expect(vistos).toMatchObject({
      "tablas perfil": "RLS activo sin forzar",
      "tablas parque": "RLS desactivado",
      "columnas puesto.sobra": "integer NOT NULL DEFAULT 7",
      "columnas puesto.desde": "timestamp with time zone DEFAULT '2026-01-01 12:00:00+00'::timestamp with time zone",
      "columnas parque.direccion": null,
      "tablas sesion": "RLS forzado UNLOGGED",
      "columnas puesto.nombre": "citext COLLATE C NOT NULL",
      "disparadores puesto.puesto_00_auditoria": expect.stringMatching(/ \(con otro modo de activación\)$/),
      "reglas horario.sin_horarios": expect.stringContaining("ON INSERT TO public.horario DO INSTEAD NOTHING"),
      "politicas horario.colada": "PERMISSIVE INSERT TO carrousel_app WITH CHECK (true)",
      "otros type public.estado_suelto": "presente",
      "otros aggregate public.suma_suelta(integer)": "presente",
      [`permisos SELECT en lo que cree ${duenio} (r) para carrousel_app`]: "concedido",
      "politicas empresa.empresa_leer": "PERMISSIVE SELECT TO carrousel_app USING (true)",
      "politicas perfil.perfil_leer": expect.stringMatching(/^PERMISSIVE SELECT TO public USING \(/),
      "funciones app_contexto()": expect.stringMatching(/ SECURITY INVOKER SET search_path=public, pg_temp · [0-9a-f]{32}$/),
      "funciones app_es_superadmin()": expect.stringMatching(/ SECURITY DEFINER · [0-9a-f]{32}$/),
      "permisos EXECUTE en app_personas_en_alcance() para PUBLIC": "concedido",
      "permisos UPDATE (rol) en perfil para carrousel_app": "concedido",
      "permisos DELETE en jornada para carrousel_app": "concedido con GRANT OPTION",
      "permisos SELECT en empresa para carrousel_app": null,
      "permisos CREATE en el esquema public para carrousel_app": "concedido",
      "permisos SELECT en pgmigrations para pg_monitor": "concedido",
      "vistas jornada_cumplimiento": expect.stringMatching(/^sin opciones · /),
      "indices a_mano": "CREATE INDEX a_mano ON public.jornada USING btree (entrada_en)",
      // Una función nueva la puede ejecutar cualquiera mientras no se le quite.
      "funciones intrusa()": expect.stringContaining("SECURITY INVOKER"),
      "permisos EXECUTE en intrusa() para PUBLIC": "concedido",
      "vistas copia": expect.stringContaining("sin opciones"),
    });
    const desactivados = Object.entries(vistos).filter(([nombre, valor]) => /^(disparadores|restricciones) horario\./.test(nombre) && valor?.endsWith("(desactivado)"));
    expect(desactivados.map(([nombre]) => nombre)).toEqual(
      expect.arrayContaining(["disparadores horario.horario_00_auditoria", expect.stringMatching(/^restricciones horario\..*fk/)]),
    );
  });
});
