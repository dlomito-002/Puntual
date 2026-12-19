-- Up Migration
-- Fase 5b: horario de cada jornada, incidencias y cumplimiento (C4, RN-18, RN-19, RN-31).
--
-- * Al entrar, la jornada guarda las horas programadas y las tolerancias de ese
--   momento. Cambiar después el horario, la zona horaria o el centro de la
--   persona no cambia lo que ya pasó.
-- * Al cerrarse, cierre quien cierre, un trigger genera sus incidencias.
-- * Las incidencias son de solo inserción (RNF-09).

ALTER TABLE jornada
  ADD COLUMN entrada_programada_en  timestamptz,
  ADD COLUMN salida_programada_en   timestamptz,
  ADD COLUMN tolerancia_entrada_min integer,
  ADD COLUMN tolerancia_salida_min  integer,
  -- El parque es de otro centro de costo que la persona, según los dos al entrar.
  ADD COLUMN parque_distinto        boolean NOT NULL DEFAULT false,
  -- O hay horario ese día, o no lo hay.
  ADD CONSTRAINT jornada_turno_completo CHECK (
    num_nonnulls(entrada_programada_en, salida_programada_en, tolerancia_entrada_min, tolerancia_salida_min) IN (0, 4)
  );
CREATE INDEX jornada_empresa_idx ON jornada (empresa_id, entrada_en DESC, id DESC);

-- RN-19: el turno es el del día local de la entrada. Si la salida es anterior a la entrada, acaba al día siguiente.
CREATE FUNCTION jornada_turno_programado(persona uuid, instante timestamptz)
RETURNS TABLE (entrada_en timestamptz, salida_en timestamptz, tolerancia_entrada_min integer, tolerancia_salida_min integer)
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT (local.dia + h.hora_entrada) AT TIME ZONE e.zona_horaria,
         (local.dia + (h.hora_salida < h.hora_entrada)::integer + h.hora_salida) AT TIME ZONE e.zona_horaria,
         h.tolerancia_entrada_min, h.tolerancia_salida_min
    FROM horario h
    JOIN empresa e ON e.id = h.empresa_id
   CROSS JOIN LATERAL (SELECT (instante AT TIME ZONE e.zona_horaria)::date AS dia) local
   WHERE h.empleado_id = persona AND h.activo AND h.dia_semana = extract(isodow FROM local.dia)
$$;

CREATE OR REPLACE FUNCTION app_jornada_entrar(parque_elegido uuid, lat numeric, lon numeric, precision_metros numeric) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := jornada_bloquear_persona();
  pq parque%ROWTYPE;
  ahora timestamptz;
  turno record;
  nueva uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM jornada j WHERE j.empleado_id = yo AND j.salida_en IS NULL) THEN
    RAISE EXCEPTION 'RN-15: ya hay una jornada abierta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'jornada_una_abierta';
  END IF;
  -- FOR SHARE: si lo están desactivando o moviendo, espera y usa el resultado.
  SELECT * INTO pq FROM parque p WHERE p.id = parque_elegido AND p.activo FOR SHARE;
  IF NOT FOUND OR NOT app_parque_en_alcance(pq.id) THEN
    RAISE EXCEPTION 'RN-17: solo se entra en parques activos del alcance propio'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'jornada_parque_en_alcance';
  END IF;

  -- RN-19: el horario de este momento queda en la jornada. Cambiarlo después no la altera.
  ahora := clock_timestamp();
  SELECT * INTO turno FROM jornada_turno_programado(yo, ahora);

  INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, entrada_lat, entrada_lon, entrada_precision_metros,
                       entrada_dentro_geocerca, entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros,
                       entrada_programada_en, salida_programada_en, tolerancia_entrada_min, tolerancia_salida_min,
                       parque_distinto)
  VALUES (pq.empresa_id, yo, pq.id, ahora, lat, lon, precision_metros,
          dentro_de_geocerca(round(lat, 6), round(lon, 6), pq.latitud, pq.longitud, pq.radio_metros),
          pq.latitud, pq.longitud, pq.radio_metros,
          turno.entrada_en, turno.salida_en, turno.tolerancia_entrada_min, turno.tolerancia_salida_min,
          pq.centro_costo_id <> (SELECT p.centro_costo_id FROM perfil p WHERE p.id = yo))
  RETURNING id INTO nueva;
  RETURN nueva;
END;
$$;

-- ── Incidencias ────────────────────────────────────────────────────────────
CREATE TABLE incidencia (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES empresa (id),
  jornada_id  uuid NOT NULL,
  empleado_id uuid NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('llegada_tarde', 'salida_temprana', 'parque_distinto', 'gps_impreciso')),
  -- Desde la hora programada, sin descontar la tolerancia y truncados.
  minutos     integer CHECK (minutos >= 0),
  detalle     text,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (jornada_id, tipo),
  FOREIGN KEY (empresa_id, jornada_id) REFERENCES jornada (empresa_id, id),
  FOREIGN KEY (empresa_id, empleado_id) REFERENCES perfil (empresa_id, id),
  CONSTRAINT incidencia_minutos CHECK ((minutos IS NOT NULL) = (tipo IN ('llegada_tarde', 'salida_temprana')))
);
CREATE INDEX incidencia_empleado_idx ON incidencia (empleado_id);

CREATE FUNCTION incidencia_impedir_cambios() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RNF-09: una incidencia no se cambia ni se borra'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'incidencia_inmutable';
END;
$$;
CREATE TRIGGER incidencia_10_impedir_cambios BEFORE UPDATE OR DELETE ON incidencia
  FOR EACH ROW EXECUTE FUNCTION incidencia_impedir_cambios();

ALTER TABLE incidencia ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
GRANT SELECT ON incidencia TO carrousel_app;
CREATE POLICY incidencia_leer ON incidencia FOR SELECT TO carrousel_app
  USING (empleado_id IN (SELECT app_personas_en_alcance()));

CREATE FUNCTION minutos_entre(desde timestamptz, hasta timestamptz) RETURNS integer
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT floor(extract(epoch FROM hasta - desde) / 60)::integer $$;

-- RN-18. Sin horario ese día, las comparaciones dan NULL y no hay incidencia.
CREATE FUNCTION jornada_generar_incidencias() RETURNS trigger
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
CREATE TRIGGER jornada_80_incidencias AFTER INSERT OR UPDATE ON jornada
  FOR EACH ROW EXECUTE FUNCTION jornada_generar_incidencias();

-- ── Cumplimiento ───────────────────────────────────────────────────────────
-- RNF-05: con los permisos de quien consulta (security_invoker), sin reglas propias.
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

-- Como app_jornada_parque, para una lista: calcula el alcance una sola vez.
CREATE FUNCTION app_jornadas_parque(ids uuid[]) RETURNS TABLE (jornada_id uuid, parque text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT j.id, p.nombre::text
    FROM jornada j JOIN parque p ON p.id = j.parque_id
   WHERE j.id = ANY (ids) AND j.empleado_id IN (SELECT app_personas_en_alcance())
$$;

REVOKE ALL ON FUNCTION jornada_turno_programado(uuid, timestamptz), incidencia_impedir_cambios(),
  minutos_entre(timestamptz, timestamptz), jornada_generar_incidencias(), app_jornadas_parque(uuid[]) FROM PUBLIC;
-- La vista se ejecuta con los permisos de la app.
GRANT EXECUTE ON FUNCTION minutos_entre(timestamptz, timestamptz), app_jornadas_parque(uuid[]) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_jornadas_parque(uuid[]);
DROP VIEW jornada_cumplimiento;
DROP TRIGGER jornada_80_incidencias ON jornada;
DROP FUNCTION jornada_generar_incidencias();
DROP FUNCTION minutos_entre(timestamptz, timestamptz);
DROP TABLE incidencia;
DROP FUNCTION incidencia_impedir_cambios();

CREATE OR REPLACE FUNCTION app_jornada_entrar(parque_elegido uuid, lat numeric, lon numeric, precision_metros numeric) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := jornada_bloquear_persona();
  pq parque%ROWTYPE;
  nueva uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM jornada j WHERE j.empleado_id = yo AND j.salida_en IS NULL) THEN
    RAISE EXCEPTION 'RN-15: ya hay una jornada abierta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'jornada_una_abierta';
  END IF;
  -- FOR SHARE: si lo están desactivando o moviendo, espera y usa el resultado.
  SELECT * INTO pq FROM parque p WHERE p.id = parque_elegido AND p.activo FOR SHARE;
  IF NOT FOUND OR NOT app_parque_en_alcance(pq.id) THEN
    RAISE EXCEPTION 'RN-17: solo se entra en parques activos del alcance propio'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'jornada_parque_en_alcance';
  END IF;

  INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, entrada_lat, entrada_lon, entrada_precision_metros,
                       entrada_dentro_geocerca, entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros)
  VALUES (pq.empresa_id, yo, pq.id, clock_timestamp(), lat, lon, precision_metros,
          dentro_de_geocerca(round(lat, 6), round(lon, 6), pq.latitud, pq.longitud, pq.radio_metros),
          pq.latitud, pq.longitud, pq.radio_metros)
  RETURNING id INTO nueva;
  RETURN nueva;
END;
$$;
DROP FUNCTION jornada_turno_programado(uuid, timestamptz);
DROP INDEX jornada_empresa_idx;
ALTER TABLE jornada
  DROP COLUMN entrada_programada_en,
  DROP COLUMN salida_programada_en,
  DROP COLUMN tolerancia_entrada_min,
  DROP COLUMN tolerancia_salida_min,
  DROP COLUMN parque_distinto;
