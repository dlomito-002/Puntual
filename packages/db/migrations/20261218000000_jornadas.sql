-- Up Migration
-- Fase 3a: marcajes de entrada y salida con geocerca (B2, RN-13 a RN-17, RNF-13).
--
-- * Quién, cuándo y si está dentro lo decide el servidor: la app solo envía el
--   parque y la posición, con su precisión.
-- * Un marcaje fuera de la geocerca se acepta y queda señalado (RN-13).
-- * Orden de bloqueo: la fila de perfil (serializa los marcajes de una persona
--   y los ordena respecto a su baja), después la jornada y el parque.

CREATE TABLE jornada (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id                  uuid NOT NULL REFERENCES empresa (id),
  empleado_id                 uuid NOT NULL,
  parque_id                   uuid NOT NULL,
  entrada_en                  timestamptz NOT NULL,
  entrada_lat                 numeric(9, 6) NOT NULL CHECK (entrada_lat BETWEEN -90 AND 90),
  entrada_lon                 numeric(9, 6) NOT NULL CHECK (entrada_lon BETWEEN -180 AND 180),
  entrada_precision_metros    numeric(10, 2) NOT NULL CHECK (entrada_precision_metros BETWEEN 0 AND 99999999),
  entrada_dentro_geocerca     boolean NOT NULL,
  -- RN-14: copia de la geocerca al entrar.
  entrada_parque_lat          numeric(9, 6) NOT NULL,
  entrada_parque_lon          numeric(9, 6) NOT NULL,
  entrada_parque_radio_metros integer NOT NULL,
  salida_en                   timestamptz,
  salida_lat                  numeric(9, 6) CHECK (salida_lat BETWEEN -90 AND 90),
  salida_lon                  numeric(9, 6) CHECK (salida_lon BETWEEN -180 AND 180),
  salida_precision_metros     numeric(10, 2) CHECK (salida_precision_metros BETWEEN 0 AND 99999999),
  salida_dentro_geocerca      boolean,
  creado_en                   timestamptz NOT NULL DEFAULT now(),
  actualizado_en              timestamptz NOT NULL DEFAULT now(),
  actualizado_por             uuid,
  UNIQUE (empresa_id, id),
  FOREIGN KEY (empresa_id, empleado_id) REFERENCES perfil (empresa_id, id),
  FOREIGN KEY (empresa_id, parque_id) REFERENCES parque (empresa_id, id),
  CONSTRAINT jornada_salida_posterior CHECK (salida_en > entrada_en),
  -- La posición de salida va completa o no va (un ajuste puede cerrar sin ella, RN-18), y nunca sin salida.
  CONSTRAINT jornada_salida_completa CHECK (
    num_nonnulls(salida_lat, salida_lon, salida_precision_metros, salida_dentro_geocerca) IN (0, 4)
    AND (salida_en IS NOT NULL OR salida_lat IS NULL)
  )
);
-- RN-15.
CREATE UNIQUE INDEX jornada_una_abierta_por_persona ON jornada (empleado_id) WHERE salida_en IS NULL;
CREATE INDEX jornada_empleado_idx ON jornada (empleado_id, entrada_en DESC);
CREATE INDEX jornada_parque_idx ON jornada (parque_id);
CREATE TRIGGER jornada_00_auditoria BEFORE INSERT OR UPDATE ON jornada
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();

-- RNF-09: ni siquiera el sistema borra jornadas.
CREATE FUNCTION jornada_impedir_borrado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RNF-09: una jornada no se borra'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'jornada_no_se_borra';
END;
$$;
CREATE TRIGGER jornada_10_impedir_borrado BEFORE DELETE ON jornada
  FOR EACH ROW EXECUTE FUNCTION jornada_impedir_borrado();

-- ── Lectura ────────────────────────────────────────────────────────────────
-- La persona en curso y, para un admin, las de su subárbol. Devuelve el
-- conjunto para que una política lo calcule una vez por consulta, no por fila.
CREATE FUNCTION app_personas_en_alcance() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id
    FROM app_contexto() ctx
    JOIN perfil p       ON p.empresa_id = ctx.empresa_id
    JOIN centro_costo c ON c.id = p.centro_costo_id
   WHERE p.id = ctx.usuario_id OR (ctx.rol = 'admin' AND c.ruta <@ ctx.ruta)
$$;

ALTER TABLE jornada ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
GRANT SELECT ON jornada TO carrousel_app;
CREATE POLICY jornada_leer ON jornada FOR SELECT TO carrousel_app
  USING (empleado_id IN (SELECT app_personas_en_alcance()));

-- Nombre del parque de una jornada visible. El parque puede haber salido del
-- alcance (traslado, CECO retirado) y entonces su propia política lo oculta.
CREATE FUNCTION app_jornada_parque(jornada_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.nombre::text
    FROM jornada j JOIN parque p ON p.id = j.parque_id
   WHERE j.id = jornada_id AND j.empleado_id IN (SELECT app_personas_en_alcance())
$$;

-- ── Geocerca (RN-13) ───────────────────────────────────────────────────────
-- Distancia sobre la esfera terrestre, en metros, frente al radio.
CREATE FUNCTION dentro_de_geocerca(lat numeric, lon numeric, centro_lat numeric, centro_lon numeric, radio_metros integer)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT ST_DistanceSphere(
    ST_MakePoint(lon::float8, lat::float8),
    ST_MakePoint(centro_lon::float8, centro_lat::float8)
  ) <= radio_metros
$$;

-- ── Marcar (B2) ────────────────────────────────────────────────────────────
-- Bloquea el perfil en curso y devuelve su id; falla si no puede marcar.
CREATE FUNCTION jornada_bloquear_persona() RETURNS uuid
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid;
BEGIN
  PERFORM 1 FROM perfil p
   WHERE p.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     FOR NO KEY UPDATE;
  -- Después del bloqueo: pudo causar baja mientras se esperaba.
  SELECT ctx.usuario_id INTO yo FROM app_contexto() ctx;
  IF yo IS NULL THEN
    RAISE EXCEPTION 'RP-02: solo una persona activa puede marcar'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'jornada_persona_activa';
  END IF;
  RETURN yo;
END;
$$;

CREATE FUNCTION app_jornada_entrar(parque_elegido uuid, lat numeric, lon numeric, precision_metros numeric) RETURNS uuid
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

-- Cierra la jornada abierta, sin mirar el alcance ni si el parque sigue activo (RN-16, RN-17).
CREATE FUNCTION app_jornada_salir(lat numeric, lon numeric, precision_metros numeric) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := jornada_bloquear_persona();
  cerrada uuid;
BEGIN
  UPDATE jornada j
     -- Siempre posterior a la entrada, aunque el reloj del servidor retroceda: nadie se queda sin poder salir.
     SET salida_en = greatest(clock_timestamp(), j.entrada_en + interval '1 microsecond'),
         salida_lat = lat,
         salida_lon = lon,
         salida_precision_metros = precision_metros,
         -- RN-14: vale la geocerca actual o la guardada al entrar.
         salida_dentro_geocerca =
           dentro_de_geocerca(round(lat, 6), round(lon, 6), p.latitud, p.longitud, p.radio_metros)
           OR dentro_de_geocerca(round(lat, 6), round(lon, 6),
                                 j.entrada_parque_lat, j.entrada_parque_lon, j.entrada_parque_radio_metros)
    FROM parque p
   WHERE j.empleado_id = yo AND j.salida_en IS NULL AND p.id = j.parque_id
  RETURNING j.id INTO cerrada;
  IF cerrada IS NULL THEN
    RAISE EXCEPTION 'RN-15: no hay una jornada abierta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'jornada_abierta';
  END IF;
  RETURN cerrada;
END;
$$;

REVOKE ALL ON FUNCTION jornada_impedir_borrado(), jornada_bloquear_persona(), app_personas_en_alcance(),
  dentro_de_geocerca(numeric, numeric, numeric, numeric, integer),
  app_jornada_parque(uuid), app_jornada_entrar(uuid, numeric, numeric, numeric),
  app_jornada_salir(numeric, numeric, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_personas_en_alcance(), app_jornada_parque(uuid),
  app_jornada_entrar(uuid, numeric, numeric, numeric), app_jornada_salir(numeric, numeric, numeric) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_jornada_salir(numeric, numeric, numeric);
DROP FUNCTION app_jornada_entrar(uuid, numeric, numeric, numeric);
DROP FUNCTION jornada_bloquear_persona();
DROP FUNCTION dentro_de_geocerca(numeric, numeric, numeric, numeric, integer);
DROP FUNCTION app_jornada_parque(uuid);
DROP TABLE jornada;
DROP FUNCTION app_personas_en_alcance();
DROP FUNCTION jornada_impedir_borrado();
