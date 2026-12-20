-- Up Migration
-- Fase 5c: ajuste de una jornada (C4, RN-18, RN-20, RNF-09).
--
-- * Un admin corrige las horas con un motivo. Las anteriores quedan en
--   ajuste_jornada, de solo inserción: cada ajuste apunta al que reemplaza.
-- * Cada ajuste es una versión de la jornada con sus propias incidencias. Se
--   muestran las de la versión vigente; las demás quedan en el historial.
-- * Orden de bloqueo: las filas de perfil (por id) y después la jornada.

CREATE TABLE ajuste_jornada (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id                  uuid NOT NULL REFERENCES empresa (id),
  jornada_id                  uuid NOT NULL,
  empleado_id                 uuid NOT NULL,
  ajustado_por                uuid NOT NULL,
  motivo                      text NOT NULL,
  entrada_en_anterior         timestamptz NOT NULL,
  salida_en_anterior          timestamptz,
  entrada_en_nueva            timestamptz NOT NULL,
  salida_en_nueva             timestamptz,
  -- El horario que tenía la jornada hasta este ajuste (RN-19).
  entrada_programada_anterior timestamptz,
  salida_programada_anterior  timestamptz,
  tolerancia_entrada_anterior integer,
  tolerancia_salida_anterior  integer,
  -- El ajuste vigente hasta este; NULL si eran las horas marcadas.
  anterior_id                 uuid,
  -- No es now(): quien esperó a otro ajuste va después de él.
  creado_en                   timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (empresa_id, jornada_id, id),
  -- Nadie corrige dos veces la misma versión.
  UNIQUE NULLS NOT DISTINCT (jornada_id, anterior_id),
  FOREIGN KEY (empresa_id, jornada_id) REFERENCES jornada (empresa_id, id),
  FOREIGN KEY (empresa_id, empleado_id) REFERENCES perfil (empresa_id, id),
  FOREIGN KEY (empresa_id, ajustado_por) REFERENCES perfil (empresa_id, id),
  FOREIGN KEY (empresa_id, jornada_id, anterior_id) REFERENCES ajuste_jornada (empresa_id, jornada_id, id),
  CONSTRAINT ajuste_motivo CHECK (motivo ~ '\S' AND length(motivo) <= 500),
  CONSTRAINT ajuste_rango CHECK (salida_en_nueva > entrada_en_nueva),
  CONSTRAINT ajuste_no_reabre CHECK (salida_en_anterior IS NULL OR salida_en_nueva IS NOT NULL),
  CONSTRAINT ajuste_cambia_algo CHECK (
    (entrada_en_anterior, salida_en_anterior) IS DISTINCT FROM (entrada_en_nueva, salida_en_nueva)
  )
);
CREATE INDEX ajuste_jornada_empleado_idx ON ajuste_jornada (empleado_id);
CREATE INDEX ajuste_jornada_autor_idx ON ajuste_jornada (ajustado_por);

CREATE FUNCTION ajuste_impedir_cambios() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RNF-09: un ajuste no se cambia ni se borra'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_inmutable';
END;
$$;
CREATE TRIGGER ajuste_jornada_10_impedir_cambios BEFORE UPDATE OR DELETE ON ajuste_jornada
  FOR EACH ROW EXECUTE FUNCTION ajuste_impedir_cambios();

ALTER TABLE ajuste_jornada ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
GRANT SELECT ON ajuste_jornada TO carrousel_app;
CREATE POLICY ajuste_jornada_leer ON ajuste_jornada FOR SELECT TO carrousel_app
  USING (empleado_id IN (SELECT app_personas_en_alcance()));

-- El ajuste que fijó las horas actuales; NULL si son las marcadas.
ALTER TABLE jornada
  ADD COLUMN ajuste_id uuid,
  ADD FOREIGN KEY (empresa_id, id, ajuste_id) REFERENCES ajuste_jornada (empresa_id, jornada_id, id);

-- ── Incidencias por versión (RN-18) ────────────────────────────────────────
ALTER TABLE incidencia
  ADD COLUMN ajuste_id uuid,
  ADD FOREIGN KEY (empresa_id, jornada_id, ajuste_id) REFERENCES ajuste_jornada (empresa_id, jornada_id, id),
  DROP CONSTRAINT incidencia_jornada_id_tipo_key,
  ADD CONSTRAINT incidencia_una_por_version UNIQUE NULLS NOT DISTINCT (jornada_id, ajuste_id, tipo);

-- Sin horario ese día, las comparaciones dan NULL y no hay incidencia.
CREATE OR REPLACE FUNCTION jornada_generar_incidencias() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  umbral integer;
  -- Ya estaba cerrada: lo que cambia es la versión, por un ajuste.
  corregida boolean := TG_OP = 'UPDATE' AND OLD.salida_en IS NOT NULL;
BEGIN
  IF NEW.salida_en IS NULL OR (corregida AND NEW.ajuste_id IS NOT DISTINCT FROM OLD.ajuste_id) THEN
    RETURN NULL;
  END IF;
  SELECT e.gps_precision_maxima_metros INTO umbral FROM empresa e WHERE e.id = NEW.empresa_id;

  INSERT INTO incidencia (empresa_id, jornada_id, empleado_id, ajuste_id, tipo, minutos, detalle)
  SELECT NEW.empresa_id, NEW.id, NEW.empleado_id, NEW.ajuste_id, i.tipo, i.minutos, i.detalle
    FROM (VALUES
      ('llegada_tarde',
       NEW.entrada_en > NEW.entrada_programada_en + make_interval(mins => NEW.tolerancia_entrada_min),
       minutos_entre(NEW.entrada_programada_en, NEW.entrada_en), NULL),
      ('salida_temprana',
       NEW.salida_en < NEW.salida_programada_en - make_interval(mins => NEW.tolerancia_salida_min),
       minutos_entre(NEW.salida_en, NEW.salida_programada_en), NULL),
      ('parque_distinto', NOT corregida AND NEW.parque_distinto, NULL, NULL),
      ('gps_impreciso',
       NOT corregida AND greatest(NEW.entrada_precision_metros, NEW.salida_precision_metros) > umbral, NULL,
       concat_ws(', ',
         CASE WHEN NEW.entrada_precision_metros > umbral THEN format('entrada %s m', ceil(NEW.entrada_precision_metros)) END,
         CASE WHEN NEW.salida_precision_metros > umbral THEN format('salida %s m', ceil(NEW.salida_precision_metros)) END,
         format('máximo %s m', umbral)))
    ) AS i (tipo, ocurre, minutos, detalle)
   WHERE i.ocurre
  UNION ALL
  -- RN-20: un ajuste corrige tiempos, no marcajes. Lo que se midió al marcar sigue igual.
  SELECT i.empresa_id, i.jornada_id, i.empleado_id, NEW.ajuste_id, i.tipo, i.minutos, i.detalle
    FROM incidencia i
   WHERE corregida AND i.jornada_id = NEW.id AND i.ajuste_id IS NOT DISTINCT FROM OLD.ajuste_id
     AND i.tipo IN ('parque_distinto', 'gps_impreciso');
  RETURN NULL;
END;
$$;

-- Lo que tenía delante quien corrige: cambia al cerrarse y con cada ajuste.
CREATE FUNCTION jornada_version(ajuste uuid, salida timestamptz) RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT concat(coalesce(ajuste::text, 'marcada'), CASE WHEN salida IS NULL THEN ':abierta' END) $$;

CREATE OR REPLACE VIEW jornada_cumplimiento WITH (security_invoker = true) AS
SELECT j.id, j.empresa_id, j.empleado_id, j.parque_id, j.entrada_en, j.entrada_dentro_geocerca,
       j.salida_en, j.salida_dentro_geocerca,
       j.entrada_programada_en, j.salida_programada_en, j.tolerancia_entrada_min, j.tolerancia_salida_min,
       -- RN-31. Solo lo trabajado: quien entra después de su hora de salida cuenta desde que entra (RN-32).
       CASE WHEN j.salida_dentro_geocerca AND j.salida_programada_en IS NOT NULL
            THEN greatest(0, minutos_entre(greatest(j.salida_programada_en, j.entrada_en), j.salida_en))
            ELSE 0
       END AS minutos_extra,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', i.tipo, 'minutos', i.minutos, 'detalle', i.detalle)
                        ORDER BY array_position(ARRAY['llegada_tarde', 'salida_temprana', 'parque_distinto'], i.tipo)), '[]')
          FROM incidencia i WHERE i.jornada_id = j.id AND i.ajuste_id IS NOT DISTINCT FROM j.ajuste_id) AS incidencias,
       j.ajuste_id, jornada_version(j.ajuste_id, j.salida_en) AS version
  FROM jornada j;

-- ── Ajustar (C4) ───────────────────────────────────────────────────────────
CREATE FUNCTION jornada_exigir_ajuste(persona uuid) RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT app_es_admin() THEN
    RAISE EXCEPTION 'RN-20: solo un admin ajusta jornadas'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_solo_admin';
  END IF;
  IF persona IS NULL OR persona NOT IN (SELECT app_personas_en_alcance()) THEN
    RAISE EXCEPTION 'RP-01: la jornada no está en el alcance de quien la ajusta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ajuste_jornada_en_alcance';
  END IF;
END;
$$;

-- Una hora NULL se queda como está. version_vista evita pisar lo que otra
-- persona cambió (o la salida que se marcó) mientras se escribía el ajuste.
CREATE FUNCTION app_jornada_ajustar(jornada_elegida uuid, version_vista text, entrada timestamptz, salida timestamptz,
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

-- El historial con el nombre de quien ajustó: su perfil puede no estar al
-- alcance de quien lee. Del más reciente al más antiguo.
CREATE FUNCTION app_jornada_ajustes(jornada_elegida uuid)
RETURNS TABLE (id uuid, motivo text, autor text, creado_en timestamptz, entrada_en_anterior timestamptz,
               salida_en_anterior timestamptz, entrada_en_nueva timestamptz, salida_en_nueva timestamptz,
               incidencias_anteriores jsonb)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT a.id, a.motivo, p.nombre_completo::text, a.creado_en, a.entrada_en_anterior, a.salida_en_anterior,
         a.entrada_en_nueva, a.salida_en_nueva,
         (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', i.tipo, 'minutos', i.minutos, 'detalle', i.detalle)
                          ORDER BY array_position(ARRAY['llegada_tarde', 'salida_temprana', 'parque_distinto'], i.tipo)), '[]')
            FROM incidencia i WHERE i.jornada_id = a.jornada_id AND i.ajuste_id IS NOT DISTINCT FROM a.anterior_id)
    FROM ajuste_jornada a JOIN perfil p ON p.id = a.ajustado_por
   WHERE a.jornada_id = jornada_elegida AND a.empleado_id IN (SELECT app_personas_en_alcance())
   ORDER BY a.creado_en DESC
$$;

REVOKE ALL ON FUNCTION ajuste_impedir_cambios(), jornada_version(uuid, timestamptz),
  jornada_exigir_ajuste(uuid), app_jornada_ajustar(uuid, text, timestamptz, timestamptz, text),
  app_jornada_ajustes(uuid) FROM PUBLIC;
-- La vista se ejecuta con los permisos de la app.
GRANT EXECUTE ON FUNCTION jornada_version(uuid, timestamptz),
  app_jornada_ajustar(uuid, text, timestamptz, timestamptz, text), app_jornada_ajustes(uuid) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_jornada_ajustes(uuid);
DROP FUNCTION app_jornada_ajustar(uuid, text, timestamptz, timestamptz, text);
DROP FUNCTION jornada_exigir_ajuste(uuid);
DROP VIEW jornada_cumplimiento;
DROP FUNCTION jornada_version(uuid, timestamptz);
CREATE OR REPLACE FUNCTION jornada_generar_incidencias() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  umbral integer;
BEGIN
  IF NEW.salida_en IS NULL OR (TG_OP = 'UPDATE' AND OLD.salida_en IS NOT NULL) THEN
    RETURN NULL;
  END IF;
  SELECT e.gps_precision_maxima_metros INTO umbral FROM empresa e WHERE e.id = NEW.empresa_id;

  INSERT INTO incidencia (empresa_id, jornada_id, empleado_id, tipo, minutos, detalle)
  SELECT NEW.empresa_id, NEW.id, NEW.empleado_id, i.tipo, i.minutos, i.detalle
    FROM (VALUES
      ('llegada_tarde',
       NEW.entrada_en > NEW.entrada_programada_en + make_interval(mins => NEW.tolerancia_entrada_min),
       minutos_entre(NEW.entrada_programada_en, NEW.entrada_en), NULL),
      ('salida_temprana',
       NEW.salida_en < NEW.salida_programada_en - make_interval(mins => NEW.tolerancia_salida_min),
       minutos_entre(NEW.salida_en, NEW.salida_programada_en), NULL),
      ('parque_distinto', NEW.parque_distinto, NULL, NULL),
      ('gps_impreciso',
       greatest(NEW.entrada_precision_metros, NEW.salida_precision_metros) > umbral, NULL,
       concat_ws(', ',
         CASE WHEN NEW.entrada_precision_metros > umbral THEN format('entrada %s m', ceil(NEW.entrada_precision_metros)) END,
         CASE WHEN NEW.salida_precision_metros > umbral THEN format('salida %s m', ceil(NEW.salida_precision_metros)) END,
         format('máximo %s m', umbral)))
    ) AS i (tipo, ocurre, minutos, detalle)
   WHERE i.ocurre;
  RETURN NULL;
END;
$$;
-- Se quedan las horas corregidas, que son las buenas, con sus incidencias. El historial se pierde.
ALTER TABLE incidencia DISABLE TRIGGER incidencia_10_impedir_cambios;
DELETE FROM incidencia i USING jornada j WHERE j.id = i.jornada_id AND i.ajuste_id IS DISTINCT FROM j.ajuste_id;
ALTER TABLE incidencia ENABLE TRIGGER incidencia_10_impedir_cambios;
ALTER TABLE incidencia
  DROP CONSTRAINT incidencia_una_por_version,
  DROP COLUMN ajuste_id,
  ADD UNIQUE (jornada_id, tipo);
ALTER TABLE jornada DROP COLUMN ajuste_id;
CREATE VIEW jornada_cumplimiento WITH (security_invoker = true) AS
SELECT j.id, j.empresa_id, j.empleado_id, j.parque_id, j.entrada_en, j.entrada_dentro_geocerca,
       j.salida_en, j.salida_dentro_geocerca,
       j.entrada_programada_en, j.salida_programada_en, j.tolerancia_entrada_min, j.tolerancia_salida_min,
       -- RN-31. Solo lo trabajado: quien entra después de su hora de salida cuenta desde que entra (RN-32).
       CASE WHEN j.salida_dentro_geocerca AND j.salida_programada_en IS NOT NULL
            THEN greatest(0, minutos_entre(greatest(j.salida_programada_en, j.entrada_en), j.salida_en))
            ELSE 0
       END AS minutos_extra,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', i.tipo, 'minutos', i.minutos, 'detalle', i.detalle)
                        ORDER BY array_position(ARRAY['llegada_tarde', 'salida_temprana', 'parque_distinto'], i.tipo)), '[]')
          FROM incidencia i WHERE i.jornada_id = j.id) AS incidencias
  FROM jornada j;
GRANT SELECT ON jornada_cumplimiento TO carrousel_app;
DROP TABLE ajuste_jornada;
DROP FUNCTION ajuste_impedir_cambios();
