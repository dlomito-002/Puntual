-- Up Migration
-- Cambiar un horario comprueba el permiso también antes de bloquear: si no, quien
-- no lo tiene haría esperar un instante a la persona (por ejemplo, para marcar).

CREATE FUNCTION horario_exigir_alcance(persona uuid) RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT app_es_admin() THEN
    RAISE EXCEPTION 'C5: solo un admin cambia horarios'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'horario_solo_admin';
  END IF;
  IF persona IS NULL OR persona NOT IN (SELECT app_personas_en_alcance()) THEN
    RAISE EXCEPTION 'RP-01: la persona no está en el alcance de quien cambia el horario'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'horario_persona_en_alcance';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION horario_exigir_alcance(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION app_horario_guardar(persona uuid, dias jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Un NULL pasaría por una semana vacía y la borraría entera.
  IF jsonb_typeof(dias) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'C5: la semana debe ser una lista de turnos'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'horario_dias';
  END IF;
  -- Antes de bloquear: quien no puede cambiarlo no debe hacer esperar a la persona.
  PERFORM horario_exigir_alcance(persona);
  -- Las dos filas en orden, para que dos admins que se editen mutuamente no se
  -- bloqueen. La de la persona pone en fila a quienes guarden su horario a la vez.
  PERFORM 1 FROM perfil p
   WHERE p.id IN (persona, nullif(current_setting('app.usuario_id', true), '')::uuid)
   ORDER BY p.id
     FOR NO KEY UPDATE;
  -- Y después: el rol o el centro pudieron cambiar mientras se esperaba.
  PERFORM horario_exigir_alcance(persona);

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

-- Down Migration
CREATE OR REPLACE FUNCTION app_horario_guardar(persona uuid, dias jsonb) RETURNS void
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
DROP FUNCTION horario_exigir_alcance(uuid);
