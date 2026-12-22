import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { ejecutar } from "../../src/importador/cli.js";
import { BLOQUEO_POR_EMPRESA } from "../../src/importador/importar.js";

const CSV = "codigo,nombre,padre\nR,Raíz,\nN,Norte,R\nN1,Norte 1,N\n";

describe("Comando importar-centros", () => {
  let carpeta: string;
  let su: pg.Client;
  let codigo: string;
  const url = () => inject("urlBaseDatos");

  beforeAll(async () => {
    carpeta = await mkdtemp(join(tmpdir(), "importar-centros-"));
    await writeFile(join(carpeta, "centros.csv"), CSV);
    await writeFile(join(carpeta, "mal.csv"), "codigo,nombre,padre\n,Sin código,\n");
    su = new pg.Client({ connectionString: url() });
    await su.connect();
    codigo = `EMP-${randomUUID().slice(0, 8)}`;
    await su.query("INSERT INTO empresa (codigo, nombre) VALUES ($1, 'Jardines del Valle')", [codigo]);
  });
  afterAll(async () => {
    await su.end();
    await rm(carpeta, { recursive: true, force: true });
  });

  async function lanzar(argumentos: string[], entorno: { DATABASE_URL?: string; INIT_CWD?: string } = { DATABASE_URL: url(), INIT_CWD: carpeta }) {
    const lineas: string[] = [];
    const salida = await ejecutar(argumentos, entorno, (linea) => lineas.push(linea));
    return { salida, texto: lineas.join("\n") };
  }
  const centros = async () =>
    (await su.query("SELECT count(*)::int AS n FROM centro_costo c JOIN empresa e ON e.id = c.empresa_id WHERE e.codigo = $1", [codigo])).rows[0]?.n;

  it("sin --aplicar simula y con --aplicar guarda; el archivo se busca desde donde se lanzó y no enseña la contraseña", async () => {
    const destino = new URL(url());
    const simulada = await lanzar(["--", "--empresa", codigo, "--archivo", "centros.csv"]);
    expect(simulada.salida).toBe(0);
    expect(simulada.texto.split("\n")[0]).toBe(`Base de datos: ${destino.hostname}:${destino.port}${destino.pathname} como ${destino.username}`);
    expect(simulada.texto).toContain("Crea 3 centros:");
    expect(simulada.texto).toContain("Simulación: no se ha guardado nada.");
    expect(await centros()).toBe(0);
    const guardada = await lanzar(["--empresa", codigo, "--archivo", join(carpeta, "centros.csv"), "--aplicar"]);
    expect(guardada).toMatchObject({ salida: 0, texto: expect.stringContaining("Guardado.") });
    expect(await centros()).toBe(3);
  });

  it("explica cómo se usa si falta algo o sobra una opción", async () => {
    expect(await lanzar([])).toMatchObject({ salida: 2, texto: expect.stringContaining("Uso: pnpm importar-centros --empresa") });
    expect(await lanzar(["--empresa", codigo, "--archivo", "centros.csv", "--otra"])).toMatchObject({ salida: 2, texto: expect.stringContaining("Uso:") });
    expect(await lanzar(["--ayuda"])).toMatchObject({ salida: 0, texto: expect.stringContaining("Uso:") });
  });

  it("pide una DATABASE_URL válida: la del usuario de las migraciones", async () => {
    expect(await lanzar(["--empresa", codigo, "--archivo", "centros.csv"], { INIT_CWD: carpeta })).toMatchObject({
      salida: 2,
      texto: expect.stringContaining("Falta DATABASE_URL"),
    });
    expect(await lanzar(["--empresa", codigo, "--archivo", "centros.csv"], { DATABASE_URL: "no es una url", INIT_CWD: carpeta })).toMatchObject({
      salida: 2,
      texto: expect.stringContaining("DATABASE_URL no es una dirección válida"),
    });
  });

  it("si no puede leer el archivo o tiene errores, lo dice y no cambia nada", async () => {
    expect(await lanzar(["--empresa", codigo, "--archivo", "no-esta.csv"])).toMatchObject({
      salida: 1,
      texto: expect.stringContaining(`No se pudo leer el archivo ${join(carpeta, "no-esta.csv")}`),
    });
    expect(await lanzar(["--empresa", codigo, "--archivo", "mal.csv", "--aplicar"])).toEqual({
      salida: 1,
      texto: "El archivo tiene errores; no se ha cambiado nada:\n  Línea 2: falta el código.",
    });
  });

  it("si la base de datos no responde o la empresa no existe, lo dice", async () => {
    const caida = await lanzar(["--empresa", codigo, "--archivo", "centros.csv"], { DATABASE_URL: "postgres://nadie:clave@127.0.0.1:1/nada", INIT_CWD: carpeta });
    expect(caida).toMatchObject({ salida: 1, texto: expect.stringContaining("No se pudo conectar a la base de datos") });
    expect(caida.texto).not.toContain("clave");
    expect(await lanzar(["--empresa", "NO-EXISTE", "--archivo", "centros.csv"])).toMatchObject({
      salida: 1,
      texto: expect.stringContaining("No se ha cambiado nada:\n  No hay ninguna empresa con el código NO-EXISTE."),
    });
  });

  it("RNF-07: si la conexión se corta a media carga lo dice, sin tumbar el proceso", async () => {
    const { rows } = await su.query<{ id: string }>("SELECT id FROM empresa WHERE codigo = $1", [codigo]);
    const nombre = `corte_${randomUUID().slice(0, 8)}`;
    const conNombre = new URL(url());
    conNombre.searchParams.set("application_name", nombre);
    await su.query("BEGIN");
    try {
      await su.query(BLOQUEO_POR_EMPRESA, [rows[0]?.id]);
      const carga = lanzar(["--empresa", codigo, "--archivo", "centros.csv", "--aplicar"], { DATABASE_URL: conNombre.toString(), INIT_CWD: carpeta });
      await vi.waitFor(async () => {
        // `su` está en una transacción, y en ella esta vista no se refresca sola.
        await su.query("SELECT pg_stat_clear_snapshot()");
        const esperando = await su.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [nombre]);
        expect(esperando.rowCount).toBe(1);
      });
      expect(await carga).toMatchObject({ salida: 1, texto: expect.stringMatching(/No se ha cambiado nada:\n.*terminating connection|No se pudo terminar la carga/) });
    } finally {
      await su.query("ROLLBACK");
    }
  });
});
