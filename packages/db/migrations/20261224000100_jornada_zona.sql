-- Up Migration
-- Fase 5d: cada jornada recuerda la zona horaria en la que se marcó (RN-19, C7).
--
-- Ahora la zona de la empresa se puede cambiar. Sin esto, un ajuste posterior
-- decidiría con la zona nueva si la entrada sigue en el día en que se marcó, y
-- una corrección de minutos podía quitarle a la jornada el horario que guardó.

ALTER TABLE jornada ADD COLUMN zona_horaria text;
-- Hasta hoy nadie podía cambiarla: la actual es la de todas. Sin triggers, porque no es un
-- cambio de la jornada: ni avisos ni auditoría.
ALTER TABLE jornada DISABLE TRIGGER USER;
UPDATE jornada j SET zona_horaria = e.zona_horaria FROM empresa e WHERE e.id = j.empresa_id;
ALTER TABLE jornada ENABLE TRIGGER USER;
ALTER TABLE jornada ALTER COLUMN zona_horaria SET NOT NULL;

-- En un trigger: vale escriba quien escriba. Pisa lo que venga, que no lo decide el cliente.
CREATE FUNCTION jornada_fijar_zona() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  SELECT e.zona_horaria INTO NEW.zona_horaria FROM empresa e WHERE e.id = NEW.empresa_id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION jornada_fijar_zona() FROM PUBLIC;
CREATE TRIGGER jornada_20_zona BEFORE INSERT ON jornada
  FOR EACH ROW EXECUTE FUNCTION jornada_fijar_zona();

CREATE OR REPLACE FUNCTION app_jornada_ajustar(jornada_elegida uuid, version_vista text, entrada timestamptz, salida timestamptz,
                                    motivo text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  persona uuid := (SELECT j.empleado_id FROM jornada j WHERE j.id = jornada_elegida);
  actual jornada%ROWTYPE;
  turno record;
  nuevo uuid;
BEGIN
  -- Antes de bloquear, para que quien no puede no haga esperar a nadie; y
  -- después, porque el rol o el centro pudieron cambiar durante la espera.
  PERFORM jornada_exigir_ajuste(persona);
  PERFORM 1 FROM perfil p WHERE p.id IN (persona, yo) ORDER BY p.id FOR NO KEY UPDATE;
  PERFORM jornada_exigir_ajuste(persona);

  SELECT * INTO actual FROM jornada j WHERE j.id = jornada_elegida FOR NO KEY UPDATE;
  IF version_vista IS DISTINCT FROM jornada_version(actual.ajuste_id, actual.salida_en) THEN
    RAISE EXCEPTION 'C4: la jornada cambió mientras se ajustaba'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_version';
  END IF;
  IF greatest(entrada, salida) > clock_timestamp() THEN
    RAISE EXCEPTION 'C4: un ajuste no puede poner una hora futura'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_futuro';
  END IF;
  entrada := coalesce(entrada, actual.entrada_en);
  salida := coalesce(salida, actual.salida_en);

  INSERT INTO ajuste_jornada (empresa_id, jornada_id, empleado_id, ajustado_por, motivo, entrada_en_anterior,
                              salida_en_anterior, entrada_en_nueva, salida_en_nueva, entrada_programada_anterior,
                              salida_programada_anterior, tolerancia_entrada_anterior, tolerancia_salida_anterior, anterior_id)
  VALUES (actual.empresa_id, actual.id, actual.empleado_id, yo, motivo, actual.entrada_en,
          actual.salida_en, entrada, salida, actual.entrada_programada_en,
          actual.salida_programada_en, actual.tolerancia_entrada_min, actual.tolerancia_salida_min, actual.ajuste_id)
  RETURNING id INTO nuevo;

  -- Nadie trabaja en dos jornadas a la vez. Una abierta llega hasta donde haga falta.
  -- Solo se mira aquí: un marcaje nunca se bloquea por esto.
  IF EXISTS (SELECT 1 FROM jornada j
              WHERE j.empleado_id = persona AND j.id <> actual.id
                AND tstzrange(j.entrada_en, j.salida_en) && tstzrange(entrada, salida)) THEN
    RAISE EXCEPTION 'RN-15: las horas se cruzan con otra jornada de la persona'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_solapado';
  END IF;

  -- RN-19: en el día local en que se marcó la entrada vale el horario que se guardó entonces,
  -- aunque un ajuste la hubiera llevado a otro. En los demás días, el vigente. Qué día es se
  -- decide con la zona de entonces: un cambio de zona no mueve de día lo ya marcado.
  IF (entrada AT TIME ZONE actual.zona_horaria)::date <> (actual.entrada_en AT TIME ZONE actual.zona_horaria)::date THEN
    SELECT a.entrada_programada_anterior AS entrada_en, a.salida_programada_anterior AS salida_en,
           a.tolerancia_entrada_anterior AS tolerancia_entrada_min, a.tolerancia_salida_anterior AS tolerancia_salida_min
      INTO turno
      FROM ajuste_jornada a
     WHERE a.jornada_id = actual.id AND a.anterior_id IS NULL
       AND (a.entrada_en_anterior AT TIME ZONE actual.zona_horaria)::date = (entrada AT TIME ZONE actual.zona_horaria)::date;
    IF NOT FOUND THEN
      SELECT * INTO turno FROM jornada_turno_programado(persona, entrada);
    END IF;
    actual.entrada_programada_en := turno.entrada_en;
    actual.salida_programada_en := turno.salida_en;
    actual.tolerancia_entrada_min := turno.tolerancia_entrada_min;
    actual.tolerancia_salida_min := turno.tolerancia_salida_min;
  END IF;

  UPDATE jornada j
     SET entrada_en = entrada, salida_en = salida, ajuste_id = nuevo,
         entrada_programada_en = actual.entrada_programada_en, salida_programada_en = actual.salida_programada_en,
         tolerancia_entrada_min = actual.tolerancia_entrada_min, tolerancia_salida_min = actual.tolerancia_salida_min
   WHERE j.id = actual.id;
  RETURN nuevo;
END;
$$;

-- Down Migration
CREATE OR REPLACE FUNCTION app_jornada_ajustar(jornada_elegida uuid, version_vista text, entrada timestamptz, salida timestamptz,
                                    motivo text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  persona uuid := (SELECT j.empleado_id FROM jornada j WHERE j.id = jornada_elegida);
  actual jornada%ROWTYPE;
  zona text;
  turno record;
  nuevo uuid;
BEGIN
  -- Antes de bloquear, para que quien no puede no haga esperar a nadie; y
  -- después, porque el rol o el centro pudieron cambiar durante la espera.
  PERFORM jornada_exigir_ajuste(persona);
  PERFORM 1 FROM perfil p WHERE p.id IN (persona, yo) ORDER BY p.id FOR NO KEY UPDATE;
  PERFORM jornada_exigir_ajuste(persona);

  SELECT * INTO actual FROM jornada j WHERE j.id = jornada_elegida FOR NO KEY UPDATE;
  IF version_vista IS DISTINCT FROM jornada_version(actual.ajuste_id, actual.salida_en) THEN
    RAISE EXCEPTION 'C4: la jornada cambió mientras se ajustaba'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_version';
  END IF;
  IF greatest(entrada, salida) > clock_timestamp() THEN
    RAISE EXCEPTION 'C4: un ajuste no puede poner una hora futura'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_futuro';
  END IF;
  entrada := coalesce(entrada, actual.entrada_en);
  salida := coalesce(salida, actual.salida_en);

  INSERT INTO ajuste_jornada (empresa_id, jornada_id, empleado_id, ajustado_por, motivo, entrada_en_anterior,
                              salida_en_anterior, entrada_en_nueva, salida_en_nueva, entrada_programada_anterior,
                              salida_programada_anterior, tolerancia_entrada_anterior, tolerancia_salida_anterior, anterior_id)
  VALUES (actual.empresa_id, actual.id, actual.empleado_id, yo, motivo, actual.entrada_en,
          actual.salida_en, entrada, salida, actual.entrada_programada_en,
          actual.salida_programada_en, actual.tolerancia_entrada_min, actual.tolerancia_salida_min, actual.ajuste_id)
  RETURNING id INTO nuevo;

  -- Nadie trabaja en dos jornadas a la vez. Una abierta llega hasta donde haga falta.
  -- Solo se mira aquí: un marcaje nunca se bloquea por esto.
  IF EXISTS (SELECT 1 FROM jornada j
              WHERE j.empleado_id = persona AND j.id <> actual.id
                AND tstzrange(j.entrada_en, j.salida_en) && tstzrange(entrada, salida)) THEN
    RAISE EXCEPTION 'RN-15: las horas se cruzan con otra jornada de la persona'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_solapado';
  END IF;

  -- RN-19: en el día local en que se marcó la entrada vale el horario que se guardó entonces,
  -- aunque un ajuste la hubiera llevado a otro. En los demás días, el vigente.
  SELECT e.zona_horaria INTO zona FROM empresa e WHERE e.id = actual.empresa_id;
  IF (entrada AT TIME ZONE zona)::date <> (actual.entrada_en AT TIME ZONE zona)::date THEN
    SELECT a.entrada_programada_anterior AS entrada_en, a.salida_programada_anterior AS salida_en,
           a.tolerancia_entrada_anterior AS tolerancia_entrada_min, a.tolerancia_salida_anterior AS tolerancia_salida_min
      INTO turno
      FROM ajuste_jornada a
     WHERE a.jornada_id = actual.id AND a.anterior_id IS NULL
       AND (a.entrada_en_anterior AT TIME ZONE zona)::date = (entrada AT TIME ZONE zona)::date;
    IF NOT FOUND THEN
      SELECT * INTO turno FROM jornada_turno_programado(persona, entrada);
    END IF;
    actual.entrada_programada_en := turno.entrada_en;
    actual.salida_programada_en := turno.salida_en;
    actual.tolerancia_entrada_min := turno.tolerancia_entrada_min;
    actual.tolerancia_salida_min := turno.tolerancia_salida_min;
  END IF;

  UPDATE jornada j
     SET entrada_en = entrada, salida_en = salida, ajuste_id = nuevo,
         entrada_programada_en = actual.entrada_programada_en, salida_programada_en = actual.salida_programada_en,
         tolerancia_entrada_min = actual.tolerancia_entrada_min, tolerancia_salida_min = actual.tolerancia_salida_min
   WHERE j.id = actual.id;
  RETURN nuevo;
END;
$$;
DROP TRIGGER jornada_20_zona ON jornada;
DROP FUNCTION jornada_fijar_zona();
ALTER TABLE jornada DROP COLUMN zona_horaria;
