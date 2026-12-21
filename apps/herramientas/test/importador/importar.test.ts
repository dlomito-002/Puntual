import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { FilaCentro } from "../../src/importador/csv.js";
import { BLOQUEO_POR_EMPRESA, importarCentros } from "../../src/importador/importar.js";

const fila = (linea: number, codigo: string, nombre: string, padre: string | null = null): FilaCentro => ({ linea, codigo, nombre, padre });
const ARBOL = [fila(2, "R", "Raíz"), fila(3, "N", "Norte", "R"), fila(4, "N1", "Norte 1", "N")];

describe("Importador de CECO contra la base de datos (RN-02)", () => {
  const conectar = async (url: string) => {
    const cliente = new pg.Client({ connectionString: url });
    await cliente.connect();
    return cliente;
  };
  let su: pg.Client;
  let operador: pg.Client;
  let empresa: { id: string; codigo: string };

  beforeAll(async () => {
    [su, operador] = await Promise.all([conectar(inject("urlBaseDatos")), conectar(inject("urlBaseDatos"))]);
  });
  beforeEach(async () => {
    const codigo = `EMP-${randomUUID().slice(0, 8)}`;
    const { rows } = await su.query<{ id: string }>("INSERT INTO empresa (codigo, nombre) VALUES ($1, 'Jardines del Valle') RETURNING id", [codigo]);
    empresa = { id: rows[0]?.id ?? "", codigo };
  });
  afterAll(async () => {
    await Promise.all([su.end(), operador.end()]);
  });

  /** Código, nombre, código del padre y si la ruta cuelga de la del padre. */
  async function centros(): Promise<{ codigo: string; nombre: string; padre: string | null; rutaBien: boolean }[]> {
    const { rows } = await su.query(
      `SELECT c.codigo::text, c.nombre::text, p.codigo::text AS padre,
              c.ruta = coalesce(p.ruta, ''::ltree) || centro_costo_etiqueta(c.id) AS "rutaBien"
         FROM centro_costo c LEFT JOIN centro_costo p ON p.id = c.padre_id
        WHERE c.empresa_id = $1 ORDER BY c.codigo`,
      [empresa.id],
    );
    return rows;
  }
  const crearCentro = async (codigo: string, nombre: string, padre: string | null = null) =>
    su.query(
      `INSERT INTO centro_costo (empresa_id, codigo, nombre, padre_id)
       VALUES ($1, $2, $3, (SELECT id FROM centro_costo WHERE empresa_id = $1 AND codigo = $4))`,
      [empresa.id, codigo, nombre, padre],
    );
  const importar = (filas: FilaCentro[], aplicar = true, cliente = operador) => importarCentros(cliente, empresa.codigo, filas, { aplicar });

  it("crea el árbol del archivo con sus rutas y, si se repite, no cambia nada", async () => {
    const primera = await importar(ARBOL);
    expect(primera).toMatchObject({ ok: true, aplicado: true, empresa: { codigo: empresa.codigo, nombre: "Jardines del Valle", activa: true } });
    expect(primera.ok && primera.plan.pasos.map((paso) => paso.tipo)).toEqual(["crear", "crear", "crear"]);
    expect(await centros()).toEqual([
      { codigo: "N", nombre: "Norte", padre: "R", rutaBien: true },
      { codigo: "N1", nombre: "Norte 1", padre: "N", rutaBien: true },
      { codigo: "R", nombre: "Raíz", padre: null, rutaBien: true },
    ]);
    expect(await importar(ARBOL)).toMatchObject({ ok: true, plan: { pasos: [], sinCambios: 3, ausentes: [] } });
  });

  it("sin aplicar, lo ensaya entero en la base de datos y no guarda nada", async () => {
    const simulada = await importar(ARBOL, false);
    expect(simulada).toMatchObject({ ok: true, aplicado: false });
    expect(simulada.ok && simulada.plan.pasos).toHaveLength(3);
    expect(await centros()).toEqual([]);
  });

  it("renombra y mueve lo que ya existe, recalcula las rutas de todo el subárbol y no toca lo que no viene", async () => {
    await crearCentro("R", "Raíz");
    await crearCentro("S", "Sur", "R");
    await crearCentro("N", "Norte", "R");
    await crearCentro("N1", "Norte 1", "N");
    await crearCentro("V", "Viejo", "R");
    const resultado = await importar([fila(2, "R", "Raíz"), fila(3, "S", "Sur nuevo", "R"), fila(4, "n", "Norte nuevo", "s")]);
    expect(resultado.ok && resultado.plan.ausentes.map((centro) => centro.codigo)).toEqual(["N1", "V"]);
    expect(await centros()).toEqual([
      { codigo: "N", nombre: "Norte nuevo", padre: "S", rutaBien: true },
      { codigo: "N1", nombre: "Norte 1", padre: "N", rutaBien: true },
      { codigo: "R", nombre: "Raíz", padre: null, rutaBien: true },
      { codigo: "S", nombre: "Sur nuevo", padre: "R", rutaBien: true },
      { codigo: "V", nombre: "Viejo", padre: "R", rutaBien: true },
    ]);
  });

  it("RN-02: intercambia padre e hijo sin pasar por un ciclo", async () => {
    await crearCentro("A", "A");
    await crearCentro("B", "B", "A");
    expect(await importar([fila(2, "A", "A", "B"), fila(3, "B", "B")])).toMatchObject({ ok: true });
    expect(await centros()).toEqual([
      { codigo: "A", nombre: "A", padre: "B", rutaBien: true },
      { codigo: "B", nombre: "B", padre: null, rutaBien: true },
    ]);
  });

  it("si el archivo no cuadra con la empresa, no cambia nada", async () => {
    await crearCentro("R", "Raíz");
    expect(await importar([fila(2, "N", "Norte nuevo"), fila(3, "R", "Raíz", "X")])).toEqual({
      ok: false,
      errores: ["Línea 3: el padre X no está en el archivo ni en la empresa."],
    });
    expect(await centros()).toEqual([{ codigo: "R", nombre: "Raíz", padre: null, rutaBien: true }]);
  });

  it("si la base de datos rechaza un paso, deshace todos y lo cuenta", async () => {
    await su.query("ALTER TABLE centro_costo ADD CONSTRAINT prueba_sin_bodegas CHECK (nombre <> 'Bodega') NOT VALID");
    try {
      const resultado = await importar([fila(2, "R", "Raíz"), fila(3, "B", "Bodega", "R")]);
      expect(resultado).toMatchObject({ ok: false, errores: [expect.stringMatching(/^La base de datos lo rechazó: .*prueba_sin_bodegas/)] });
      expect(await centros()).toEqual([]);
    } finally {
      await su.query("ALTER TABLE centro_costo DROP CONSTRAINT prueba_sin_bodegas");
    }
  });

  it("si cortan la conexión a mitad, lo cuenta y no se guarda nada", async () => {
    const [cortada, rival] = await Promise.all([conectar(inject("urlBaseDatos")), conectar(inject("urlBaseDatos"))]);
    cortada.on("error", () => undefined);
    try {
      const pid = (await cortada.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]?.pid;
      await rival.query("BEGIN");
      await rival.query(BLOQUEO_POR_EMPRESA, [empresa.id]);
      const resultado = importar(ARBOL, true, cortada);
      const esperando = async () =>
        (await su.query("SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'", [pid])).rowCount === 1;
      while (!(await esperando())) {
        await new Promise((seguir) => setTimeout(seguir, 50));
      }
      await su.query("SELECT pg_terminate_backend($1)", [pid]);
      expect(await resultado).toEqual({ ok: false, errores: [expect.stringMatching(/^La base de datos lo rechazó: terminating connection/)] });
      await rival.query("COMMIT");
      expect(await centros()).toEqual([]);
    } finally {
      await Promise.all([cortada.end(), rival.end()]);
    }
  });

  it("un fallo que no es de la base de datos llega tal cual, aunque tampoco se pueda deshacer", async () => {
    const roto = {
      query: async (sql: string) => {
        if (sql === "BEGIN") {
          return { rows: [] };
        }
        throw new Error(sql === "ROLLBACK" ? "sin conexión" : "fallo del programa");
      },
    } as unknown as pg.ClientBase;
    await expect(importarCentros(roto, empresa.codigo, ARBOL, { aplicar: true })).rejects.toThrow("fallo del programa");
  });

  it("busca la empresa por su código, sin distinguir mayúsculas, y avisa si no existe", async () => {
    expect(await importarCentros(operador, empresa.codigo.toLowerCase(), ARBOL, { aplicar: false })).toMatchObject({ ok: true });
    expect(await importarCentros(operador, "NO-EXISTE", ARBOL, { aplicar: true })).toEqual({
      ok: false,
      errores: ["No hay ninguna empresa con el código NO-EXISTE."],
    });
  });

  it("también carga una empresa desactivada, y lo dice", async () => {
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [empresa.id]);
    expect(await importar(ARBOL)).toMatchObject({ ok: true, empresa: { activa: false } });
  });

  it("RLS: se niega con el usuario de la API, que no salta el RLS", async () => {
    const app = await conectar(inject("urlApp"));
    try {
      expect(await importar(ARBOL, true, app)).toEqual({
        ok: false,
        errores: ["El usuario app_prueba no salta el RLS: usa el de las migraciones, dueño de las tablas."],
      });
    } finally {
      await app.end();
    }
  });

  it("dos cargas a la vez en la misma empresa van de una en una: la segunda ve lo que hizo la primera", async () => {
    const otro = await conectar(inject("urlBaseDatos"));
    try {
      const [una, otra] = await Promise.all([importar(ARBOL), importar(ARBOL, true, otro)]);
      const creados = [una, otra].map((resultado) => (resultado.ok ? resultado.plan.pasos.length : -1)).sort();
      expect(creados).toEqual([0, 3]);
    } finally {
      await otro.end();
    }
  });

  it("RNF-14: una carga entera da un solo aviso en tiempo real, y una simulación ninguno", async () => {
    const oyente = await conectar(inject("urlBaseDatos"));
    const avisos: unknown[] = [];
    oyente.on("notification", ({ payload }) => {
      const aviso = JSON.parse(payload ?? "null") as { empresa: string };
      if (aviso.empresa === empresa.id) {
        avisos.push(aviso);
      }
    });
    try {
      await oyente.query("LISTEN carrousel_cambios");
      await importar(ARBOL, false);
      await importar(ARBOL);
      await oyente.query("SELECT 1");
      expect(avisos).toEqual([{ tema: "centros", persona: null, empresa: empresa.id }]);
    } finally {
      await oyente.end();
    }
  });
});
