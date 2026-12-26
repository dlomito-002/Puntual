import { hash } from "@node-rs/argon2";
import type pg from "pg";
import { CENTROS, CLAVE_DEMO, CODIGO_DEMO, MARCAJES_DE_AYER, PARQUE, PERSONAS, TURNO, USUARIO_API } from "./datos.js";

const DIAS_DE_LA_SEMANA = 7;

async function insertar(cliente: pg.Client, sql: string, parametros: readonly unknown[]): Promise<string> {
  const { rows } = await cliente.query<{ id: string }>(`${sql} RETURNING id`, [...parametros]);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error(`No se guardó nada: ${sql}`);
  }
  return id;
}

/** El rol de grupo lo crean las migraciones; su usuario se crea una vez por servidor. */
async function crearUsuarioApi(cliente: pg.Client): Promise<void> {
  const { rowCount } = await cliente.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [USUARIO_API.nombre]);
  if (rowCount === 0) {
    // CREATE ROLE no admite parámetros. Son constantes de este repositorio.
    await cliente.query(`CREATE ROLE ${USUARIO_API.nombre} LOGIN PASSWORD '${USUARIO_API.clave}' IN ROLE carrousel_app`);
  }
}

async function crearCentros(cliente: pg.Client, empresa: string): Promise<ReadonlyMap<string, string>> {
  let ids: ReadonlyMap<string, string> = new Map();
  for (const { codigo, nombre, padre } of CENTROS) {
    const id = await insertar(cliente, "INSERT INTO centro_costo (empresa_id, codigo, nombre, padre_id) VALUES ($1, $2, $3, $4)", [
      empresa,
      codigo,
      nombre,
      padre === null ? null : ids.get(padre),
    ]);
    ids = new Map([...ids, [codigo, id]]);
  }
  return ids;
}

async function crearPersonas(cliente: pg.Client, empresa: string, centros: ReadonlyMap<string, string>): Promise<void> {
  const contrasena = await hash(CLAVE_DEMO);
  for (const { email, nombre, rol, centro } of PERSONAS) {
    const id = await insertar(cliente, "INSERT INTO cuenta (email, nombre, contrasena_hash, email_verificado_en) VALUES ($1, $2, $3, now())", [
      email,
      nombre,
      contrasena,
    ]);
    await insertar(cliente, "INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo) VALUES ($1, $2, $3, $4, $5, $6)", [
      id,
      empresa,
      centros.get(centro),
      rol,
      email,
      nombre,
    ]);
    if (rol === "empleado") {
      await cliente.query(
        `INSERT INTO horario (empresa_id, empleado_id, dia_semana, hora_entrada, hora_salida)
         SELECT $1, $2, dia, $3, $4 FROM generate_series(1, $5::int) dia`,
        [empresa, id, TURNO.entrada, TURNO.salida, DIAS_DE_LA_SEMANA],
      );
    }
  }
}

/** Como la guardaría `app_jornada_entrar`, que solo sabe marcar con la hora actual. Se cierra aparte: así nacen sus incidencias. */
async function crearJornadaDeAyer(cliente: pg.Client, empresa: string, parque: string): Promise<void> {
  const { entrada, salida, precisionMetros } = MARCAJES_DE_AYER;
  const jornada = await insertar(
    cliente,
    `INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, entrada_lat, entrada_lon, entrada_precision_metros,
                          entrada_dentro_geocerca, entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros,
                          entrada_programada_en, salida_programada_en, tolerancia_entrada_min, tolerancia_salida_min)
     SELECT e.id, p.id, q.id, ayer.entrada, q.latitud, q.longitud, $3, true, q.latitud, q.longitud, q.radio_metros,
            t.entrada_en, t.salida_en, t.tolerancia_entrada_min, t.tolerancia_salida_min
       FROM empresa e
       JOIN perfil p ON p.empresa_id = e.id AND p.rol = 'empleado'
       JOIN parque q ON q.id = $2
       CROSS JOIN LATERAL (SELECT ((now() AT TIME ZONE e.zona_horaria)::date - 1 + $4::time) AT TIME ZONE e.zona_horaria AS entrada) ayer
       CROSS JOIN LATERAL jornada_turno_programado(p.id, ayer.entrada) t
      WHERE e.id = $1`,
    [empresa, parque, precisionMetros, entrada],
  );
  await cliente.query(
    `UPDATE jornada SET salida_en = ((entrada_en AT TIME ZONE zona_horaria)::date + $2::time) AT TIME ZONE zona_horaria,
            salida_lat = entrada_lat, salida_lon = entrada_lon, salida_precision_metros = $3, salida_dentro_geocerca = true
      WHERE id = $1`,
    [jornada, salida, precisionMetros],
  );
}

/** Todo o nada. Devuelve false si la empresa ya existía: entonces no la toca. */
export async function sembrar(cliente: pg.Client): Promise<boolean> {
  await cliente.query("BEGIN");
  try {
    await crearUsuarioApi(cliente);
    const { rowCount } = await cliente.query("SELECT 1 FROM empresa WHERE codigo = $1", [CODIGO_DEMO]);
    const esNueva = rowCount === 0;
    if (esNueva) {
      const empresa = await insertar(cliente, "INSERT INTO empresa (codigo, nombre) VALUES ($1, 'Jardines Demo')", [CODIGO_DEMO]);
      const centros = await crearCentros(cliente, empresa);
      const parque = await insertar(
        cliente,
        `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, radio_metros, centro_costo_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [empresa, PARQUE.codigo, PARQUE.nombre, PARQUE.latitud, PARQUE.longitud, PARQUE.radioMetros, centros.get(PARQUE.centro)],
      );
      await crearPersonas(cliente, empresa, centros);
      await crearJornadaDeAyer(cliente, empresa, parque);
    }
    await cliente.query("COMMIT");
    return esNueva;
  } catch (error) {
    // Lo que cuenta es por qué falló: si además se cortó la conexión, Postgres ya lo deshace solo.
    await cliente.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
