-- Up Migration
-- Fase 5a: horario semanal de cada persona (doc 02, B6, C5).
--
-- * Horas locales de la empresa: qué instante es cada una depende del día (RNF-15).
-- * Si la salida es anterior a la entrada, el turno termina al día siguiente.
-- * Un horario no es historial: los días que se quitan, se borran.

CREATE TABLE horario (
  empresa_id             uuid NOT NULL REFERENCES empresa (id),
  empleado_id            uuid NOT NULL,
  -- ISO: 1 es lunes.
  dia_semana             smallint NOT NULL CONSTRAINT horario_dia_semana CHECK (dia_semana BETWEEN 1 AND 7),
  hora_entrada           time NOT NULL,
  hora_salida            time NOT NULL,
  tolerancia_entrada_min integer NOT NULL DEFAULT 10,
  tolerancia_salida_min  integer NOT NULL DEFAULT 10,
  activo                 boolean NOT NULL DEFAULT true,
  creado_en              timestamptz NOT NULL DEFAULT now(),
  actualizado_en         timestamptz NOT NULL DEFAULT now(),
  actualizado_por        uuid,
  PRIMARY KEY (empleado_id, dia_semana),
  FOREIGN KEY (empresa_id, empleado_id) REFERENCES perfil (empresa_id, id),
  CONSTRAINT horario_horas_distintas CHECK (hora_entrada <> hora_salida),
  -- Postgres admite las 24:00, que son las 00:00 del día siguiente.
  CONSTRAINT horario_horas_validas CHECK (
    hora_entrada < '24:00' AND hora_salida < '24:00'
    AND date_trunc('minute', hora_entrada) = hora_entrada AND date_trunc('minute', hora_salida) = hora_salida
  ),
  CONSTRAINT horario_tolerancias CHECK (
    tolerancia_entrada_min BETWEEN 0 AND 240 AND tolerancia_salida_min BETWEEN 0 AND 240
  )
);
CREATE TRIGGER horario_00_auditoria BEFORE INSERT OR UPDATE ON horario
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();
CREATE TRIGGER horario_90_avisar AFTER INSERT OR UPDATE OR DELETE ON horario
  FOR EACH ROW EXECUTE FUNCTION avisar_cambio('horarios', 'empleado_id');

ALTER TABLE horario ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
GRANT SELECT ON horario TO carrousel_app;
CREATE POLICY horario_leer ON horario FOR SELECT TO carrousel_app
  USING (empleado_id IN (SELECT app_personas_en_alcance()));

-- Sustituye la semana entera de una persona. `dias`: [{dia, entrada, salida, toleranciaEntrada, toleranciaSalida}].
CREATE FUNCTION app_horario_guardar(persona uuid, dias jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Un NULL pasaría por una semana vacía y la borraría entera.
  IF jsonb_typeof(dias) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'C5: la semana debe ser una lista de turnos'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'horario_dias';
  END IF;
  -- Las dos filas en orden, para que dos admins que se editen mutuamente no se
  -- bloqueen. La de la persona pone en fila a quienes guarden su horario a la vez.
  PERFORM 1 FROM perfil p
   WHERE p.id IN (persona, nullif(current_setting('app.usuario_id', true), '')::uuid)
   ORDER BY p.id
     FOR NO KEY UPDATE;
  -- Después del bloqueo: el rol o el centro pudieron cambiar mientras se esperaba.
  IF NOT app_es_admin() THEN
    RAISE EXCEPTION 'C5: solo un admin cambia horarios'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'horario_solo_admin';
  END IF;
  IF persona IS NULL OR persona NOT IN (SELECT app_personas_en_alcance()) THEN
    RAISE EXCEPTION 'RP-01: la persona no está en el alcance de quien cambia el horario'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'horario_persona_en_alcance';
  END IF;

  DELETE FROM horario h
   WHERE h.empleado_id = persona
     AND h.dia_semana NOT IN (SELECT d.dia FROM jsonb_to_recordset(dias) AS d(dia smallint));
  INSERT INTO horario AS h (empresa_id, empleado_id, dia_semana, hora_entrada, hora_salida,
                            tolerancia_entrada_min, tolerancia_salida_min)
  SELECT p.empresa_id, p.id, d.dia, d.entrada, d.salida, d."toleranciaEntrada", d."toleranciaSalida"
    FROM perfil p, jsonb_to_recordset(dias)
      AS d(dia smallint, entrada time, salida time, "toleranciaEntrada" integer, "toleranciaSalida" integer)
   WHERE p.id = persona
  ON CONFLICT (empleado_id, dia_semana) DO UPDATE
    SET hora_entrada = excluded.hora_entrada, hora_salida = excluded.hora_salida,
        tolerancia_entrada_min = excluded.tolerancia_entrada_min,
        tolerancia_salida_min = excluded.tolerancia_salida_min, activo = true
  WHERE (h.hora_entrada, h.hora_salida, h.tolerancia_entrada_min, h.tolerancia_salida_min, h.activo)
        IS DISTINCT FROM (excluded.hora_entrada, excluded.hora_salida, excluded.tolerancia_entrada_min,
                          excluded.tolerancia_salida_min, true);
END;
$$;
REVOKE ALL ON FUNCTION app_horario_guardar(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_horario_guardar(uuid, jsonb) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_horario_guardar(uuid, jsonb);
DROP TABLE horario;
