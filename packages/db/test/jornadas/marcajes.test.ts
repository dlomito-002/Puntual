import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearParque, insertar } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const sinPermiso = { code: "42501" };
const viola = (constraint: string) => ({ code: "23514", constraint });
const ID_INEXISTENTE = "00000000-0000-0000-0000-000000000009";
/** Centro de los parques de prueba (apoyo.ts), con 100 m de radio. */
const CENTRO = { lat: 14.6349, lon: -90.5069 };
/** Un grado de latitud son unos 111,2 km: 0,0008° ≈ 89 m y 0,001° ≈ 111 m. */
const DENTRO = { lat: CENTRO.lat + 0.0008, lon: CENTRO.lon };
const FUERA = { lat: CENTRO.lat + 0.001, lon: CENTRO.lon };
const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

interface Punto {
  lat: number;
  lon: number;
}

describe("Marcajes de entrada y salida (B2, RN-13 a RN-17)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const SQL_ENTRAR = "SELECT app_jornada_entrar($1, $2, $3, $4) AS id";
  const SQL_SALIR = "SELECT app_jornada_salir($1, $2, $3) AS id";
  const entrar = (quien: string | null, parque: string, punto: Punto = CENTRO, precision = 12.5) =>
    comoUsuarioConfirmando(app, quien, async (c) => {
      const { rows } = await c.query<{ id: string }>(SQL_ENTRAR, [parque, punto.lat, punto.lon, precision]);
      return rows[0]?.id as string;
    });
  const salir = (quien: string | null, punto: Punto = CENTRO, precision = 8) =>
    comoUsuarioConfirmando(app, quien, async (c) => {
      const { rows } = await c.query<{ id: string }>(SQL_SALIR, [punto.lat, punto.lon, precision]);
      return rows[0]?.id as string;
    });
  const jornada = async (id: string) =>
    (await su.query<Record<string, unknown>>("SELECT * FROM jornada WHERE id = $1", [id])).rows[0] ?? {};

  describe("Entrada", () => {
    it("RN-13 / RN-14 / RN-17: guarda la posición, la copia de la geocerca y la hora del servidor", async () => {
      const { empNorte1 } = e.a.perfiles;
      const antes = Date.now();
      const fila = await jornada(await entrar(empNorte1, e.a.parques.pqNorte1, DENTRO));
      expect(fila).toMatchObject({
        empresa_id: e.a.empresa,
        empleado_id: empNorte1,
        parque_id: e.a.parques.pqNorte1,
        entrada_lat: "14.635700",
        entrada_lon: "-90.506900",
        entrada_precision_metros: "12.50",
        entrada_dentro_geocerca: true,
        entrada_parque_lat: "14.634900",
        entrada_parque_lon: "-90.506900",
        entrada_parque_radio_metros: 100,
        salida_en: null,
        salida_dentro_geocerca: null,
      });
      expect(Math.abs((fila.entrada_en as Date).getTime() - antes)).toBeLessThan(5000);
    });

    it("RN-13: fuera del radio se acepta y queda señalada", async () => {
      const id = await entrar(e.a.perfiles.empNorte1, e.a.parques.pqNorte1, FUERA);
      expect(await jornada(id)).toMatchObject({ entrada_dentro_geocerca: false });
    });

    it("RN-13: mide sobre la esfera: lejos del ecuador un grado de longitud es más corto", async () => {
      const { empresa, centros, perfiles } = e.a;
      const { id: parque } = await crearParque(su, empresa, centros.norte1, { latitud: 60, longitud: 179.9995 });
      // 0,0015° de longitud a 60° son 83 m (en el ecuador serían 167), y aquí cruzan el antimeridiano.
      const id = await entrar(perfiles.empNorte1, parque, { lat: 60, lon: -179.999 });
      expect(await jornada(id)).toMatchObject({ entrada_dentro_geocerca: true });
    });

    it("RN-17: solo en parques activos de su alcance", async () => {
      const { empNorte1, empExtra } = e.a.perfiles;
      const { id: cerrado } = await crearParque(su, e.a.empresa, e.a.centros.norte1, { activo: false });
      for (const parque of [e.a.parques.pqSur, e.b.pqB, cerrado, ID_INEXISTENTE]) {
        await expect(entrar(empNorte1, parque)).rejects.toMatchObject(viola("jornada_parque_en_alcance"));
      }
      // CECO adicional habilitado en el parque.
      await expect(entrar(empExtra, e.a.parques.pqNorte1)).resolves.toBeTruthy();
    });

    it("RN-17: un admin marca en los parques de su subárbol", async () => {
      await expect(entrar(e.a.perfiles.adminNorte, e.a.parques.pqNorte1)).resolves.toBeTruthy();
      await expect(entrar(e.a.perfiles.adminRaiz, e.a.parques.pqSur)).resolves.toBeTruthy();
    });

    it("RN-15: no se abre otra jornada con una abierta, tampoco a la vez ni desde el sistema", async () => {
      const { empNorte1 } = e.a.perfiles;
      const { pqNorte1 } = e.a.parques;
      await otra.query("BEGIN");
      await otra.query("SELECT set_config('app.usuario_id', $1, true)", [empNorte1]);
      await otra.query(SQL_ENTRAR, [pqNorte1, CENTRO.lat, CENTRO.lon, 5]);
      const segunda = entrar(empNorte1, pqNorte1).catch((error: unknown) => error);
      await esperar(200);
      await otra.query("COMMIT");
      expect(await segunda).toMatchObject(viola("jornada_una_abierta"));
      await expect(entrar(empNorte1, pqNorte1)).rejects.toMatchObject(viola("jornada_una_abierta"));
      await expect(
        su.query(
          `INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, entrada_lat, entrada_lon, entrada_precision_metros,
             entrada_dentro_geocerca, entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros)
           SELECT empresa_id, empleado_id, parque_id, now(), 0, 0, 1, true, 0, 0, 1 FROM jornada WHERE empleado_id = $1`,
          [empNorte1],
        ),
      ).rejects.toMatchObject({ code: "23505", constraint: "jornada_una_abierta_por_persona" });
    });

    it("RP-02 / RN-03: ni de baja, ni con la empresa suspendida, ni sin identidad se puede marcar", async () => {
      const { empNorte1, empSur } = e.a.perfiles;
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [empNorte1]);
      await expect(entrar(empNorte1, e.a.parques.pqNorte1)).rejects.toMatchObject(viola("jornada_persona_activa"));
      await expect(entrar(null, e.a.parques.pqNorte1)).rejects.toMatchObject(viola("jornada_persona_activa"));
      await entrar(empSur, e.a.parques.pqSur);
      await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
      await expect(salir(empSur)).rejects.toMatchObject(viola("jornada_persona_activa"));
    });

    it("RP-02: si la dan de baja mientras marca, no entra", async () => {
      const { empNorte1 } = e.a.perfiles;
      await su.query("BEGIN");
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [empNorte1]);
      const intento = entrar(empNorte1, e.a.parques.pqNorte1).catch((error: unknown) => error);
      await esperar(200);
      await su.query("COMMIT");
      expect(await intento).toMatchObject(viola("jornada_persona_activa"));
    });

    it("RN-17: si desactivan el parque mientras marca, no entra", async () => {
      const { pqNorte1 } = e.a.parques;
      await su.query("BEGIN");
      await su.query("UPDATE parque SET activo = false WHERE id = $1", [pqNorte1]);
      const intento = entrar(e.a.perfiles.empNorte1, pqNorte1).catch((error: unknown) => error);
      await esperar(200);
      await su.query("COMMIT");
      expect(await intento).toMatchObject(viola("jornada_parque_en_alcance"));
    });

    it("RN-13: rechaza coordenadas o precisiones imposibles", async () => {
      const { empNorte1 } = e.a.perfiles;
      for (const [punto, precision] of [
        [{ lat: 90.1, lon: 0 }, 5],
        [{ lat: 0, lon: -180.1 }, 5],
        [{ lat: Number.NaN, lon: 0 }, 5],
        [CENTRO, -1],
        [CENTRO, Number.NaN],
      ] as const) {
        await expect(entrar(empNorte1, e.a.parques.pqNorte1, punto, precision)).rejects.toMatchObject({ code: "23514" });
      }
    });
  });

  describe("Salida", () => {
    it("RN-13 / RN-16: cierra la jornada abierta, con su propia posición", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await entrar(empNorte1, e.a.parques.pqNorte1);
      expect(await salir(empNorte1, FUERA)).toBe(id);
      const fila = await jornada(id);
      expect(fila).toMatchObject({
        entrada_dentro_geocerca: true,
        salida_lat: "14.635900",
        salida_lon: "-90.506900",
        salida_precision_metros: "8.00",
        salida_dentro_geocerca: false,
      });
      expect(fila.salida_en as Date > (fila.entrada_en as Date)).toBe(true);
      await expect(salir(empNorte1)).rejects.toMatchObject(viola("jornada_abierta"));
      await expect(entrar(empNorte1, e.a.parques.pqNorte1)).resolves.not.toBe(id);
    });

    it("RN-14: vale la geocerca guardada al entrar aunque muevan el parque, y también la actual", async () => {
      const { empNorte1, empSur } = e.a.perfiles;
      const { pqNorte1, pqSur } = e.a.parques;
      const lejos = { lat: 15, lon: -91 };
      const conLaGuardada = await entrar(empNorte1, pqNorte1);
      const conLaActual = await entrar(empSur, pqSur);
      await su.query("UPDATE parque SET latitud = $2, longitud = $3 WHERE id = ANY($1)", [[pqNorte1, pqSur], lejos.lat, lejos.lon]);
      await salir(empNorte1, DENTRO);
      await salir(empSur, lejos);
      expect(await jornada(conLaGuardada)).toMatchObject({ salida_dentro_geocerca: true, entrada_parque_lat: "14.634900" });
      expect(await jornada(conLaActual)).toMatchObject({ salida_dentro_geocerca: true });
    });

    it("RN-14: si amplían el radio durante el turno, la salida cuenta con el nuevo", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await entrar(empNorte1, e.a.parques.pqNorte1);
      await su.query("UPDATE parque SET radio_metros = 200 WHERE id = $1", [e.a.parques.pqNorte1]);
      await salir(empNorte1, FUERA);
      expect(await jornada(id)).toMatchObject({ salida_dentro_geocerca: true, entrada_parque_radio_metros: 100 });
    });

    it("RN-17: se puede salir aunque desactiven el parque o trasladen a la persona", async () => {
      const { empNorte1, empSur } = e.a.perfiles;
      await entrar(empNorte1, e.a.parques.pqNorte1);
      await entrar(empSur, e.a.parques.pqSur);
      await su.query("UPDATE parque SET activo = false WHERE id = $1", [e.a.parques.pqNorte1]);
      await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [empSur, e.a.centros.extra]);
      await expect(salir(empNorte1)).resolves.toBeTruthy();
      await expect(salir(empSur)).resolves.toBeTruthy();
    });

    it("RN-16: una jornada olvidada durante días se cierra", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await entrar(empNorte1, e.a.parques.pqNorte1);
      await su.query("UPDATE jornada SET entrada_en = now() - interval '9 days' WHERE id = $1", [id]);
      await expect(salir(empNorte1)).resolves.toBe(id);
    });

    it("RN-16: si el reloj del servidor retrocede, la salida se guarda igual y queda después de la entrada", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await entrar(empNorte1, e.a.parques.pqNorte1);
      await su.query("UPDATE jornada SET entrada_en = now() + interval '5 minutes' WHERE id = $1", [id]);
      await salir(empNorte1);
      const fila = await jornada(id);
      expect(fila.salida_en as Date >= (fila.entrada_en as Date)).toBe(true);
    });

    it("RN-15: sin jornada abierta no hay salida, y nadie cierra la de otro", async () => {
      await entrar(e.a.perfiles.empNorte1, e.a.parques.pqNorte1);
      for (const otro of [e.a.perfiles.empNorte, e.a.perfiles.adminNorte]) {
        await expect(salir(otro)).rejects.toMatchObject(viola("jornada_abierta"));
      }
    });

    it("RN-16: la hora de salida se toma al cerrar: no queda antes que una entrada que aún se guardaba", async () => {
      const { empNorte1 } = e.a.perfiles;
      // La salida llega mientras la entrada aún se está guardando: espera y queda después.
      await otra.query("BEGIN");
      await otra.query("SELECT set_config('app.usuario_id', $1, true)", [empNorte1]);
      await otra.query("SELECT 1 FROM perfil WHERE id = $1", [empNorte1]);
      await app.query("BEGIN");
      await app.query("SELECT set_config('app.usuario_id', $1, true)", [empNorte1]);
      await app.query("SELECT now()");
      await esperar(20);
      await otra.query(SQL_ENTRAR, [e.a.parques.pqNorte1, CENTRO.lat, CENTRO.lon, 5]);
      const salida = app.query<{ id: string }>(SQL_SALIR, [CENTRO.lat, CENTRO.lon, 5]);
      await esperar(100);
      await otra.query("COMMIT");
      const id = (await salida).rows[0]?.id ?? "";
      const { rows } = await app.query<{ despues: boolean }>(
        "SELECT salida_en > entrada_en + interval '50 ms' AS despues FROM jornada WHERE id = $1",
        [id],
      );
      await app.query("COMMIT");
      expect(rows).toEqual([{ despues: true }]);
    });
  });

  describe("Integridad y permisos", () => {
    const visibles = (quien: string | null) =>
      comoUsuario(app, quien, async (c) => (await c.query<{ id: string }>("SELECT id FROM jornada")).rows.map((r) => r.id).sort());

    it("RP-01: cada persona ve las suyas; un admin, las de su subárbol; nadie más", async () => {
      const { empNorte1, empSur, empNorte, adminNorte, adminRaiz } = e.a.perfiles;
      const norte = await entrar(empNorte1, e.a.parques.pqNorte1);
      const sur = await entrar(empSur, e.a.parques.pqSur);
      expect(await visibles(empNorte1)).toEqual([norte]);
      expect(await visibles(adminNorte)).toEqual([norte]);
      expect(await visibles(adminRaiz)).toEqual([norte, sur].sort());
      for (const otro of [empNorte, e.b.adminB, null]) {
        expect(await visibles(otro)).toEqual([]);
      }
      await su.query("UPDATE perfil SET activo = false WHERE id = ANY($1)", [[empNorte1, adminNorte]]);
      expect(await visibles(empNorte1)).toEqual([]);
      expect(await visibles(adminNorte)).toEqual([]);
    });

    it("RN-17: el nombre del parque se ve en las jornadas visibles, aunque ya no esté en el alcance", async () => {
      const { empSur, empNorte, adminRaiz } = e.a.perfiles;
      const id = await entrar(empSur, e.a.parques.pqSur);
      await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [empSur, e.a.centros.extra]);
      const nombre = (quien: string) =>
        comoUsuario(app, quien, async (c) => (await c.query<{ n: string | null }>("SELECT app_jornada_parque($1) AS n", [id])).rows[0]?.n);
      expect(await nombre(empSur)).toBe("Parque");
      expect(await nombre(adminRaiz)).toBe("Parque");
      expect(await nombre(empNorte)).toBeNull();
      expect(await nombre(e.b.adminB)).toBeNull();
    });

    it("RNF-01: la app no escribe la tabla: ni horas, ni geocerca, ni empleado", async () => {
      const { empNorte1 } = e.a.perfiles;
      await entrar(empNorte1, e.a.parques.pqNorte1);
      for (const sql of [
        "INSERT INTO jornada (entrada_en) VALUES (now())",
        "UPDATE jornada SET entrada_dentro_geocerca = true",
        "DELETE FROM jornada",
      ]) {
        await expect(comoUsuario(app, empNorte1, (c) => c.query(sql))).rejects.toMatchObject(sinPermiso);
      }
    });

    it("RNF-09 / RN-09: una jornada no se borra, ni su persona ni su parque", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await entrar(empNorte1, e.a.parques.pqNorte1);
      await expect(su.query("DELETE FROM jornada WHERE id = $1", [id])).rejects.toMatchObject(viola("jornada_no_se_borra"));
      await expect(su.query("DELETE FROM perfil WHERE id = $1", [empNorte1])).rejects.toMatchObject({ code: "23503" });
    });

    it("RN-01: no enlaza un parque o una persona de otra empresa, aunque escriba el sistema", async () => {
      const base = {
        empresa_id: e.a.empresa,
        empleado_id: e.a.perfiles.empNorte1,
        parque_id: e.a.parques.pqNorte1,
        entrada_en: new Date(),
        entrada_lat: 0,
        entrada_lon: 0,
        entrada_precision_metros: 1,
        entrada_dentro_geocerca: true,
        entrada_parque_lat: 0,
        entrada_parque_lon: 0,
        entrada_parque_radio_metros: 1,
      };
      for (const ajeno of [{ parque_id: e.b.pqB }, { empleado_id: e.b.adminB }]) {
        await expect(insertar(su, "jornada", { ...base, ...ajeno })).rejects.toMatchObject({ code: "23503" });
      }
    });

    it("RN-16: la salida debe ser posterior a la entrada, y sus datos van juntos", async () => {
      const id = await entrar(e.a.perfiles.empNorte1, e.a.parques.pqNorte1);
      await expect(su.query("UPDATE jornada SET salida_en = entrada_en WHERE id = $1", [id])).rejects.toMatchObject(
        viola("jornada_salida_posterior"),
      );
      for (const cambio of ["salida_lat = 1, salida_lon = 1, salida_precision_metros = 1, salida_dentro_geocerca = true", "salida_en = now() + interval '1 hour', salida_lat = 1"]) {
        await expect(su.query(`UPDATE jornada SET ${cambio} WHERE id = $1`, [id])).rejects.toMatchObject(
          viola("jornada_salida_completa"),
        );
      }
    });

    it("RNF-08: PUBLIC no puede ejecutar las funciones de jornada", async () => {
      const { rows } = await su.query<{ p: boolean }>(
        `SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc
          WHERE proname LIKE 'app\\_jornada\\_%' 
             OR proname IN ('app_personas_en_alcance', 'dentro_de_geocerca', 'jornada_bloquear_persona')`,
      );
      expect(rows).toEqual(Array.from({ length: 8 }, () => ({ p: false })));
    });
  });
});
