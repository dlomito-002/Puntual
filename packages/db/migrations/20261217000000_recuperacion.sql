-- Up Migration
-- Fase 2b: recuperación de contraseña por correo (A3, RNF-08).
--
-- * Se guarda solo el SHA-256 del token; el valor viaja una vez, en el enlace.
-- * Cada enlace sirve una vez y gastarlo gasta los demás de la cuenta. Pedir uno
--   nuevo no anula los anteriores (un tercero podría anular el de la víctima);
--   se conservan como mucho recuperaciones_maximas_por_cuenta().
-- * Consumirlo prueba la posesión del correo: cierra todas las sesiones (también
--   las de quien hubiera registrado ese correo antes, A2) y marca el correo como
--   verificado.
-- * Correo inexistente y existente se tratan igual hacia fuera: la API responde
--   lo mismo en ambos casos.

ALTER TABLE cuenta ADD COLUMN email_verificado_en timestamptz;

CREATE TABLE recuperacion_contrasena (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  cuenta_id  uuid NOT NULL REFERENCES cuenta (id) ON DELETE CASCADE,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  expira_en  timestamptz NOT NULL,
  CHECK (expira_en > creado_en)
);
CREATE INDEX recuperacion_contrasena_cuenta ON recuperacion_contrasena (cuenta_id);
CREATE INDEX recuperacion_contrasena_expira ON recuperacion_contrasena (expira_en);
ALTER TABLE recuperacion_contrasena ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- Cambiar el correo de una cuenta anula la prueba de posesión del anterior y
-- sus enlaces pendientes.
CREATE FUNCTION cuenta_anular_verificacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.email_verificado_en := NULL;
  DELETE FROM recuperacion_contrasena WHERE cuenta_id = NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER cuenta_10_anular_verificacion BEFORE UPDATE OF email ON cuenta
  FOR EACH ROW WHEN (NEW.email IS DISTINCT FROM OLD.email)
  EXECUTE FUNCTION cuenta_anular_verificacion();
REVOKE ALL ON FUNCTION cuenta_anular_verificacion() FROM PUBLIC;

-- Enlaces vivos por cuenta: al superarlo se borran los más antiguos.
CREATE FUNCTION recuperaciones_maximas_por_cuenta() RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT 3 $$;

-- Vigencia máxima de un enlace de recuperación.
CREATE FUNCTION recuperacion_vigencia_maxima() RETURNS interval
LANGUAGE sql IMMUTABLE AS $$ SELECT interval '24 hours' $$;

-- Emite un enlace si la cuenta existe. Devuelve si lo emitió: la API solo
-- envía el correo en ese caso, pero responde igual en ambos.
CREATE FUNCTION app_recuperacion_emitir(correo citext, hash bytea, vigencia interval)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  destino cuenta%ROWTYPE;
BEGIN
  IF vigencia IS NULL OR vigencia <= interval '0' OR vigencia > recuperacion_vigencia_maxima() THEN
    RAISE EXCEPTION 'la vigencia del enlace debe estar entre 0 y %', recuperacion_vigencia_maxima()
      USING ERRCODE = 'check_violation', CONSTRAINT = 'recuperacion_vigencia';
  END IF;

  DELETE FROM recuperacion_contrasena WHERE expira_en <= now();

  SELECT * INTO destino FROM cuenta c WHERE c.email = correo;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO recuperacion_contrasena (token_hash, cuenta_id, expira_en)
  VALUES (hash, destino.id, now() + vigencia);
  DELETE FROM recuperacion_contrasena
   WHERE token_hash IN (
     SELECT r.token_hash FROM recuperacion_contrasena r
      WHERE r.cuenta_id = destino.id
      ORDER BY r.creado_en DESC, r.expira_en DESC
     OFFSET recuperaciones_maximas_por_cuenta()
   );
  RETURN true;
END;
$$;

-- Consume un enlace vigente: fija la contraseña, cierra todas las sesiones y
-- marca el correo como verificado. Sin enlace vigente, no devuelve filas.
CREATE FUNCTION app_recuperacion_consumir(hash bytea, nuevo_hash text)
RETURNS TABLE (id uuid, email citext)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  destino uuid;
BEGIN
  DELETE FROM recuperacion_contrasena r
   WHERE r.token_hash = hash AND r.expira_en > now()
  RETURNING r.cuenta_id INTO destino;
  IF destino IS NULL THEN
    RETURN;
  END IF;

  UPDATE cuenta c
     SET contrasena_hash = nuevo_hash,
         email_verificado_en = coalesce(c.email_verificado_en, now())
   WHERE c.id = destino;
  DELETE FROM sesion s WHERE s.usuario_id = destino;
  DELETE FROM recuperacion_contrasena r WHERE r.cuenta_id = destino;

  RETURN QUERY SELECT c.id, c.email FROM cuenta c WHERE c.id = destino;
END;
$$;

REVOKE ALL ON FUNCTION app_recuperacion_emitir(citext, bytea, interval), app_recuperacion_consumir(bytea, text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_recuperacion_emitir(citext, bytea, interval), app_recuperacion_consumir(bytea, text)
  TO carrousel_app;

-- Down Migration
DROP FUNCTION app_recuperacion_consumir(bytea, text);
DROP FUNCTION app_recuperacion_emitir(citext, bytea, interval);
DROP FUNCTION recuperacion_vigencia_maxima();
DROP FUNCTION recuperaciones_maximas_por_cuenta();
DROP TRIGGER cuenta_10_anular_verificacion ON cuenta;
DROP FUNCTION cuenta_anular_verificacion();
DROP TABLE recuperacion_contrasena;
ALTER TABLE cuenta DROP COLUMN email_verificado_en;
