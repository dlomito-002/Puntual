import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import { VARIANTES_RESTAURADAS } from "@carrousel/db/catalogo";
import { ejecutar } from "../../src/verificador/cli.js";
import { como, crearBase, direccion } from "../bases.js";

const CLAVE = "clave-del-rol";

describe("Comando verificar-entorno", () => {
  let referencia: string;
  const su = (sql: string, base = referencia) => como(direccion(inject("urlBaseDatos"), base), (c) => c.query(sql));
  const urlApi = (base = referencia) => direccion(inject("urlApp"), base);

  /** Los usuarios son de todo el servidor, no de una base: se quitan para que no cuenten en la prueba siguiente. */
  let limpiar: string[] = [];

  beforeAll(async () => {
    referencia = await crearBase();
  });
  afterEach(async () => {
    for (const sql of limpiar) {
      await su(sql);
    }
    limpiar = [];
  });

  async function lanzar(argumentos: string[], DATABASE_URL: string | undefined = urlApi()) {
    const lineas: string[] = [];
    const salida = await ejecutar(argumentos, { DATABASE_URL }, (linea) => lineas.push(linea));
    return { salida, lineas };
  }
  /** Un usuario como el que crearía quien despliega, con lo que haya hecho mal. */
  async function crearRol(opciones: string): Promise<{ nombre: string; url: string }> {
    const nombre = `api_${randomUUID().slice(0, 8)}`;
    await su(`CREATE ROLE ${nombre} LOGIN PASSWORD '${CLAVE}' ${opciones}`);
    limpiar = [`DROP ROLE ${nombre}`, ...limpiar];
    return { nombre, url: direccion(inject("urlApp"), referencia, { nombre, clave: CLAVE }) };
  }
  /** Como si las migraciones las hubiera aplicado ese usuario. */
  const cederTodo = (base: string, nombre: string) =>
    su(
      `DO $$ DECLARE orden text; BEGIN
         FOR orden IN
           SELECT format('ALTER TABLE %s OWNER TO ${nombre}', c.oid::regclass) FROM pg_class c
            WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
           UNION ALL
           SELECT format('ALTER FUNCTION %s OWNER TO ${nombre}', p.oid::regprocedure) FROM pg_proc p
            WHERE pronamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
         LOOP EXECUTE orden; END LOOP;
       END $$`,
      base,
    );
  const BIEN_ESQUEMA = "✓ Esquema, permisos y funciones";

  it("RNF-23: una base recién migrada, con el usuario de la API, está como se espera", async () => {
    const { host, username } = new URL(urlApi());
    expect(await lanzar([])).toEqual({
      salida: 0,
      lineas: [
        `Base de datos: ${host}/${referencia} como ${username}`,
        "✓ Usuario de la API",
        BIEN_ESQUEMA,
        "– App publicada: sin revisar (usa --url)",
        "Todo está como se espera.",
      ],
    });
  });

  it("nota las migraciones sin aplicar y los cambios a mano, y termina con fallo", async () => {
    const base = await crearBase(referencia);
    await su("DROP FUNCTION app_jornada_salir(numeric, numeric, numeric); GRANT INSERT ON jornada TO carrousel_app; ALTER TABLE perfil NO FORCE ROW LEVEL SECURITY", base);
    const { salida, lineas } = await lanzar([], urlApi(base));
    expect(salida).toBe(1);
    expect(lineas).toEqual([
      expect.stringContaining(base),
      "✓ Usuario de la API",
      "✗ Esquema, permisos y funciones",
      "    No coincide la tabla perfil: se esperaba «RLS forzado» y hay «RLS activo sin forzar».",
      "    Falta la función app_jornada_salir(numeric,numeric,numeric).",
      "    Falta el permiso EXECUTE en app_jornada_salir(numeric,numeric,numeric) para carrousel_app.",
      "    Sobra el permiso INSERT en jornada para carrousel_app.",
      "    El esquema solo cambia con migraciones (RNF-12). Si falta algo, aplica las pendientes con pnpm db:migrate;",
      "    si sobra o no coincide, la base de datos es de otra versión o se cambió a mano.",
      "– App publicada: sin revisar (usa --url)",
      "Hay 4 problemas.",
    ]);
  });

  it("en una base sin migrar lo resume", async () => {
    const base = `vacia_${randomUUID().slice(0, 8)}`;
    await como(inject("urlBaseDatos"), (c) => c.query(`CREATE DATABASE ${base} TEMPLATE template0`));
    const { salida, lineas } = await lanzar([], urlApi(base));
    expect(salida).toBe(1);
    expect(lineas).toContainEqual(expect.stringMatching(/^ {4}Faltan \d+ tablas, por ejemplo ajuste_jornada\.$/));
    expect(lineas.length).toBeLessThan(40);
  });

  it.each([
    ["SUPERUSER", "es superusuario: la API debe conectarse con un usuario normal, miembro de carrousel_app"],
    ["BYPASSRLS IN ROLE carrousel_app", "se salta el RLS (BYPASSRLS)"],
    ["CREATEROLE IN ROLE carrousel_app", "puede crear usuarios (CREATEROLE)"],
    ["CREATEDB IN ROLE carrousel_app", "puede crear bases de datos (CREATEDB)"],
    ["REPLICATION IN ROLE carrousel_app", "puede copiar toda la base de datos (REPLICATION)"],
  ])("RP-01: no admite que la API se conecte con un usuario %s", async (opciones, motivo) => {
    const { nombre, url } = await crearRol(opciones);
    const { salida, lineas } = await lanzar([], url);
    expect(salida).toBe(1);
    // El usuario habitual de la API sigue ahí, así que hay dos.
    const otro = `    También pueden actuar como la aplicación: ${new URL(urlApi()).username}. Solo debe ser miembro de carrousel_app el usuario de la API.`;
    expect(lineas.slice(1, 5)).toEqual(["✗ Usuario de la API", `    ${nombre} ${motivo}.`, otro, BIEN_ESQUEMA]);
  });

  it("RP-01: el rol de la aplicación no puede iniciar sesión ni tener nada de más", async () => {
    await su("ALTER ROLE carrousel_app LOGIN CREATEDB");
    limpiar = ["ALTER ROLE carrousel_app NOLOGIN NOCREATEDB"];
    expect((await lanzar([])).lineas.slice(1, 4)).toEqual([
      "✗ Usuario de la API",
      "    carrousel_app puede crear bases de datos (CREATEDB).",
      "    carrousel_app puede iniciar sesión (LOGIN).",
    ]);
  });

  it("RP-01: nadie más puede actuar como la aplicación, salvo quien aplica las migraciones", async () => {
    const espia = await crearRol("IN ROLE carrousel_app");
    expect((await lanzar([])).lineas[2]).toBe(`    También pueden actuar como la aplicación: ${espia.nombre}. Solo debe ser miembro de carrousel_app el usuario de la API.`);
    // Sin ser superusuario, quien crea carrousel_app queda como miembro suyo.
    const base = await crearBase(referencia);
    limpiar = [`DROP DATABASE ${base} WITH (FORCE)`, ...limpiar];
    await su(`ALTER ROLE ${espia.nombre} BYPASSRLS`);
    await cederTodo(base, espia.nombre);
    expect(await lanzar([], urlApi(base))).toMatchObject({ salida: 0 });
  });

  it("RP-01: la API no llega a otros esquemas ni puede crearlos", async () => {
    const base = await crearBase(referencia);
    const { username } = new URL(urlApi());
    await su(`CREATE SCHEMA ajeno; CREATE SCHEMA cerrado; GRANT USAGE ON SCHEMA ajeno TO PUBLIC; GRANT CREATE ON DATABASE ${base} TO carrousel_app`, base);
    expect((await lanzar([], urlApi(base))).lineas.slice(2, 5).toSorted()).toEqual([
      `    ${username} llega a otros esquemas (ajeno): solo debe usar public.`,
      `    ${username} puede crear esquemas en la base de datos (CREATE).`,
      "    carrousel_app puede crear esquemas en la base de datos (CREATE).",
    ]);
  });

  it("no cuenta los esquemas ni las extensiones que trae puestos la imagen del servidor", async () => {
    // La base que crea la imagen: con topology, tiger…
    expect((await lanzar([], inject("urlApp"))).lineas.slice(1, 3)).toEqual(["✓ Usuario de la API", BIEN_ESQUEMA]);
  });

  it("RP-01: tampoco con uno que no es miembro de carrousel_app, no hereda de él o lo es de algo más", async () => {
    const suelto = await crearRol("");
    expect((await lanzar([], suelto.url)).lineas[2]).toBe(`    ${suelto.nombre} no tiene los permisos de carrousel_app: hazlo miembro con GRANT carrousel_app TO ${suelto.nombre}.`);
    const sinHerencia = await crearRol("NOINHERIT IN ROLE carrousel_app");
    expect((await lanzar([], sinHerencia.url)).lineas[2]).toContain("no tiene los permisos de carrousel_app");
    // También si no hereda sus permisos: podría ponérselos con SET ROLE.
    const deMas = await crearRol("IN ROLE carrousel_app");
    await su(`GRANT pg_read_all_data TO ${deMas.nombre} WITH INHERIT FALSE`);
    expect(await lanzar([], deMas.url)).toMatchObject({ salida: 1, lineas: { 2: `    ${deMas.nombre} es también miembro de pg_read_all_data: solo debe serlo de carrousel_app.` } });
  });

  it("RP-02: ni con uno que trae puesta la identidad de una persona", async () => {
    const { nombre, url } = await crearRol("IN ROLE carrousel_app");
    await su(`ALTER ROLE ${nombre} SET app.usuario_id = '${randomUUID()}'`);
    expect((await lanzar([], url)).lineas[2]).toBe(`    ${nombre} se conecta con app.usuario_id ya puesto: vería los datos de esa persona sin iniciar sesión.`);
  });

  it.each(["FUNCTION app_contexto()", "TABLE jornada", "VIEW jornada_cumplimiento"])(
    "el dueño de todo tiene que ser el mismo y saltarse el RLS: si no, lo que comprueba permisos no ve nada (%s)",
    async (cosa) => {
      const base = await crearBase(referencia);
      const { nombre } = await crearRol("");
      await su(`ALTER ${cosa} OWNER TO ${nombre}`, base);
      limpiar = [`DROP DATABASE ${base} WITH (FORCE)`, ...limpiar];
      const varios = expect.stringMatching(/^ {4}Las tablas y funciones son de varios usuarios \(.+, .+\): deben ser todas del que aplica las migraciones\.$/);
      expect((await lanzar([], urlApi(base))).lineas.slice(1, 5)).toEqual([
        "✗ Usuario de la API",
        `    ${nombre}, dueño de tablas o funciones, no se salta el RLS: las migraciones deben aplicarse con un usuario SUPERUSER o BYPASSRLS.`,
        varios,
        BIEN_ESQUEMA,
      ]);
      await su(`ALTER ROLE ${nombre} BYPASSRLS`, base);
      expect((await lanzar([], urlApi(base))).lineas.slice(1, 4)).toEqual(["✗ Usuario de la API", varios, BIEN_ESQUEMA]);
    },
  );

  it("el dueño de lo que traen las extensiones da igual", async () => {
    const base = await crearBase(referencia);
    const { nombre } = await crearRol("");
    limpiar = [`DROP DATABASE ${base} WITH (FORCE)`, ...limpiar];
    await su(`ALTER TABLE spatial_ref_sys OWNER TO ${nombre}; ALTER FUNCTION postgis_version() OWNER TO ${nombre}`, base);
    expect(await lanzar([], urlApi(base))).toMatchObject({ salida: 0 });
  });

  it("da por buena una base restaurada de una copia", async () => {
    const base = await crearBase(referencia);
    for (const [cosa, definicion] of Object.entries(VARIANTES_RESTAURADAS.restricciones ?? {})) {
      const [tabla, restriccion] = cosa.split(".");
      await su(`ALTER TABLE ${tabla} DROP CONSTRAINT ${restriccion}, ADD CONSTRAINT ${restriccion} ${definicion}`, base);
    }
    expect(await lanzar([], urlApi(base))).toMatchObject({ salida: 0 });
  });

  it("con --url revisa también la app publicada", async () => {
    const url = ["--", "--url", "http://127.0.0.1:1/"];
    const { salida, lineas } = await lanzar(url);
    expect(salida).toBe(1);
    expect(lineas.slice(3)).toEqual(["✗ App publicada en http://127.0.0.1:1", expect.stringContaining("No se pudo abrir"), "Hay 1 problema."]);
    // Y suma los problemas de los tres apartados.
    const base = await crearBase(referencia);
    await su("DROP INDEX jornada_parque_idx; CREATE SCHEMA ajeno; GRANT USAGE ON SCHEMA ajeno TO PUBLIC", base);
    expect((await lanzar(url, urlApi(base))).lineas.at(-1)).toBe("Hay 3 problemas.");
  });

  it("explica cómo se usa si algo está mal escrito", async () => {
    expect(await lanzar(["--ayuda"])).toMatchObject({ salida: 0, lineas: { 0: "Uso: pnpm verificar-entorno [--url <https://dirección-de-la-app>]" } });
    expect(await lanzar(["--otra"])).toMatchObject({ salida: 2, lineas: { 0: expect.stringContaining("Uso:") } });
    for (const url of ["app.ejemplo.test", "ftp://app.ejemplo.test", "https://app.ejemplo.test/ruta", "https://yo:clave@app.ejemplo.test"]) {
      expect(await lanzar(["--url", url])).toEqual({ salida: 2, lineas: ["--url es la dirección de la app, sin ruta: https://app.ejemplo.com"] });
    }
  });

  it("pide la DATABASE_URL de la API y dice si no puede conectarse", async () => {
    const lineas: string[] = [];
    expect(await ejecutar([], {}, (linea) => lineas.push(linea))).toBe(2);
    expect(lineas).toEqual(["Falta DATABASE_URL: la misma con la que se conecta la API."]);
    expect(await lanzar([], "no es una url")).toMatchObject({ salida: 2 });
    const caida = await lanzar([], "postgres://nadie:clave@127.0.0.1:1/nada");
    expect(caida).toMatchObject({ salida: 1, lineas: { 1: expect.stringContaining("No se pudo conectar a la base de datos") } });
    expect(caida.lineas.join()).not.toContain("clave");
  });
});
