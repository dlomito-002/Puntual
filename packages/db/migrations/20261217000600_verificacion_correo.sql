-- Up Migration
-- Fase 2f: confirmar el correo antes de solicitar el alta (A2, A4, RNF-08).
--
-- * El enlace solo vale con la sesión de la misma cuenta. Así, quien recibe un
--   correo porque otra persona registró su dirección no se la valida al pulsar.
-- * Se guarda solo el SHA-256 del token. Gastar uno gasta los demás; pedir otro
--   no anula los anteriores.
-- * Sin correo confirmado no hay solicitud, así que registro_pendiente ya no
--   necesita email_verificado: sería siempre cierto.
-- * El Down repone la estructura, no los datos: las pendientes sin correo
--   confirmado se borran y la columna vuelve como cierta.

CREATE TABLE verificacion_correo (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  cuenta_id  uuid NOT NULL REFERENCES cuenta (id) ON DELETE CASCADE,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  expira_en  timestamptz NOT NULL,
  CHECK (expira_en > creado_en)
);
CREATE INDEX verificacion_correo_cuenta_idx ON verificacion_correo (cuenta_id);
CREATE INDEX verificacion_correo_expira_idx ON verificacion_correo (expira_en);
ALTER TABLE verificacion_correo ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

CREATE FUNCTION verificacion_vigencia() RETURNS interval
LANGUAGE sql IMMUTABLE AS $$ SELECT interval '24 hours' $$;

-- Enlaces vivos por cuenta: al superarlo se borran los más antiguos.
CREATE FUNCTION verificaciones_maximas_por_cuenta() RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT 3 $$;

-- Con el correo cambiado o ya confirmado (también por recuperación, Google o
-- invitación), los enlaces pendientes sobran.
CREATE FUNCTION cuenta_descartar_verificaciones() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM verificacion_correo v WHERE v.cuenta_id = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER cuenta_40_descartar_verificaciones AFTER UPDATE OF email, email_verificado_en ON cuenta
  FOR EACH ROW WHEN (
    NEW.email IS DISTINCT FROM OLD.email
    OR (OLD.email_verificado_en IS NULL AND NEW.email_verificado_en IS NOT NULL)
  )
  EXECUTE FUNCTION cuenta_descartar_verificaciones();

CREATE FUNCTION app_mi_correo() RETURNS TABLE (email citext, verificado boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.email, c.email_verificado_en IS NOT NULL FROM cuenta c
   WHERE c.id = nullif(current_setting('app.usuario_id', true), '')::uuid
$$;

-- Bloquea la cuenta en curso y exige que la sesión siga viva: pudo recuperarla
-- su dueño desde que se comprobó.
CREATE FUNCTION cuenta_en_curso_bloquear(sesion_actual bytea) RETURNS cuenta
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  yo cuenta%ROWTYPE;
BEGIN
  SELECT * INTO yo FROM cuenta c
   WHERE c.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM sesion s WHERE s.token_hash = sesion_actual AND s.usuario_id = yo.id AND s.expira_en > now()
  ) THEN
    RAISE EXCEPTION 'RNF-08: la sesión ya no es válida'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'verificacion_sesion_vigente';
  END IF;
  RETURN yo;
END;
$$;

-- Emite un enlace y devuelve a qué correo enviarlo; NULL si ya está confirmado.
CREATE FUNCTION app_verificacion_emitir(hash bytea, sesion_actual bytea) RETURNS citext
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo cuenta%ROWTYPE;
BEGIN
  yo := cuenta_en_curso_bloquear(sesion_actual);
  IF yo.email_verificado_en IS NOT NULL THEN
    RETURN NULL;
  END IF;
  DELETE FROM verificacion_correo WHERE token_hash IN (
    SELECT v.token_hash FROM verificacion_correo v WHERE v.expira_en <= now() FOR UPDATE SKIP LOCKED
  );
  -- clock_timestamp y no now(): tras esperar el bloqueo, este enlace es el más reciente y el recorte no lo toca.
  INSERT INTO verificacion_correo (token_hash, cuenta_id, creado_en, expira_en)
  VALUES (hash, yo.id, clock_timestamp(), clock_timestamp() + verificacion_vigencia());
  DELETE FROM verificacion_correo
   WHERE token_hash IN (
     SELECT v.token_hash FROM verificacion_correo v
      WHERE v.cuenta_id = yo.id
      ORDER BY v.creado_en DESC
     OFFSET verificaciones_maximas_por_cuenta()
   );
  RETURN yo.email;
END;
$$;

CREATE FUNCTION app_verificacion_confirmar(hash bytea, sesion_actual bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo cuenta%ROWTYPE;
BEGIN
  yo := cuenta_en_curso_bloquear(sesion_actual);
  IF NOT EXISTS (
    SELECT 1 FROM verificacion_correo v WHERE v.token_hash = hash AND v.cuenta_id = yo.id AND v.expira_en > now()
  ) THEN
    RAISE EXCEPTION 'RNF-08: el enlace no existe, caducó o es de otra cuenta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'verificacion_vigente';
  END IF;
  -- El trigger de cuenta gasta este enlace y los demás.
  UPDATE cuenta c SET email_verificado_en = now() WHERE c.id = yo.id;
END;
$$;

REVOKE ALL ON FUNCTION cuenta_descartar_verificaciones(), cuenta_en_curso_bloquear(bytea), app_mi_correo(),
  app_verificacion_emitir(bytea, bytea), app_verificacion_confirmar(bytea, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_mi_correo(), app_verificacion_emitir(bytea, bytea),
  app_verificacion_confirmar(bytea, bytea) TO carrousel_app;

-- ── Solicitar el alta exige el correo confirmado ──────────────────────────
DELETE FROM registro_pendiente WHERE estado = 'pendiente' AND NOT email_verificado;
ALTER TABLE registro_pendiente DROP COLUMN email_verificado;

CREATE OR REPLACE FUNCTION app_alta_solicitar(codigo_empresa citext, nombre_declarado text, puesto_declarado text, sesion_actual bytea)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo cuenta%ROWTYPE;
  destino uuid;
  nueva uuid;
BEGIN
  SELECT * INTO yo FROM cuenta c
   WHERE c.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM sesion s WHERE s.token_hash = sesion_actual AND s.usuario_id = yo.id AND s.expira_en > now()
  ) THEN
    RAISE EXCEPTION 'A4: la sesión ya no es válida'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_sesion_vigente';
  END IF;
  IF EXISTS (SELECT 1 FROM perfil p WHERE p.id = yo.id) THEN
    RAISE EXCEPTION 'RN-10: la cuenta ya tiene un perfil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_sin_perfil';
  END IF;
  IF yo.email_verificado_en IS NULL THEN
    RAISE EXCEPTION 'RNF-08: hay que confirmar el correo antes de solicitar el alta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_correo_verificado';
  END IF;
  SELECT e.id INTO destino FROM empresa e WHERE e.codigo = codigo_empresa AND e.activa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A4: el código de empresa no es válido'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_codigo_empresa';
  END IF;

  DELETE FROM registro_pendiente r WHERE r.cuenta_id = yo.id AND r.estado = 'pendiente';
  INSERT INTO registro_pendiente (cuenta_id, empresa_id, email, nombre_completo, puesto)
  VALUES (yo.id, destino, yo.email, nombre_declarado, puesto_declarado)
  RETURNING id INTO nueva;
  RETURN nueva;
END;
$$;

-- Down Migration
ALTER TABLE registro_pendiente ADD COLUMN email_verificado boolean NOT NULL DEFAULT true;
ALTER TABLE registro_pendiente ALTER COLUMN email_verificado DROP DEFAULT;
GRANT SELECT (email_verificado) ON registro_pendiente TO carrousel_app;

CREATE OR REPLACE FUNCTION app_alta_solicitar(codigo_empresa citext, nombre_declarado text, puesto_declarado text, sesion_actual bytea)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo cuenta%ROWTYPE;
  destino uuid;
  nueva uuid;
BEGIN
  SELECT * INTO yo FROM cuenta c
   WHERE c.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM sesion s WHERE s.token_hash = sesion_actual AND s.usuario_id = yo.id AND s.expira_en > now()
  ) THEN
    RAISE EXCEPTION 'A4: la sesión ya no es válida'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_sesion_vigente';
  END IF;
  IF EXISTS (SELECT 1 FROM perfil p WHERE p.id = yo.id) THEN
    RAISE EXCEPTION 'RN-10: la cuenta ya tiene un perfil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_sin_perfil';
  END IF;
  SELECT e.id INTO destino FROM empresa e WHERE e.codigo = codigo_empresa AND e.activa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A4: el código de empresa no es válido'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_codigo_empresa';
  END IF;

  DELETE FROM registro_pendiente r WHERE r.cuenta_id = yo.id AND r.estado = 'pendiente';
  INSERT INTO registro_pendiente (cuenta_id, empresa_id, email, email_verificado, nombre_completo, puesto)
  VALUES (yo.id, destino, yo.email, yo.email_verificado_en IS NOT NULL, nombre_declarado, puesto_declarado)
  RETURNING id INTO nueva;
  RETURN nueva;
END;
$$;

DROP FUNCTION app_verificacion_confirmar(bytea, bytea);
DROP FUNCTION app_verificacion_emitir(bytea, bytea);
DROP FUNCTION cuenta_en_curso_bloquear(bytea);
DROP FUNCTION app_mi_correo();
DROP TRIGGER cuenta_40_descartar_verificaciones ON cuenta;
DROP FUNCTION cuenta_descartar_verificaciones();
DROP FUNCTION verificaciones_maximas_por_cuenta();
DROP FUNCTION verificacion_vigencia();
DROP TABLE verificacion_correo;
