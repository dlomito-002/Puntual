-- Up Migration
-- Fase 2c: acceso con Google (A1, RNF-08).
--
-- * La identidad es el sujeto ("sub") de Google, que no cambia; el correo solo
--   sirve para encontrar la cuenta la primera vez.
-- * Enlazar una cuenta existente exige que Google sea la autoridad del correo
--   (lo decide la API). Si la cuenta nunca lo verificó, pudo registrarla otra
--   persona (A2): pierde contraseña, nombre, sesiones, enlaces
--   y códigos.
-- * El APK termina el acceso en el navegador del sistema, que no comparte
--   cookies con la app: recibe un código de un solo uso ligado a un reto PKCE.
-- * Orden de bloqueo en todas las funciones: primero la fila de cuenta y
--   después lo que cuelga de ella, para no interbloquearse.

CREATE TABLE identidad_google (
  sujeto    text PRIMARY KEY CHECK (char_length(sujeto) BETWEEN 1 AND 255),
  cuenta_id uuid NOT NULL UNIQUE REFERENCES cuenta (id) ON DELETE CASCADE,
  creado_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE identidad_google ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

CREATE TABLE codigo_acceso (
  codigo_hash bytea PRIMARY KEY CHECK (octet_length(codigo_hash) = 32),
  cuenta_id   uuid NOT NULL REFERENCES cuenta (id) ON DELETE CASCADE,
  reto        bytea NOT NULL CHECK (octet_length(reto) = 32),
  creado_en   timestamptz NOT NULL DEFAULT now(),
  expira_en   timestamptz NOT NULL,
  CHECK (expira_en > creado_en)
);
CREATE INDEX codigo_acceso_cuenta ON codigo_acceso (cuenta_id);
CREATE INDEX codigo_acceso_expira ON codigo_acceso (expira_en);
ALTER TABLE codigo_acceso ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- Lo que tarda la app en recibir el enlace y canjear el código.
CREATE FUNCTION codigo_acceso_vigencia() RETURNS interval
LANGUAGE sql IMMUTABLE AS $$ SELECT interval '2 minutes' $$;

-- Un código pendiente equivale a una sesión: no sobrevive a un cambio de contraseña.
CREATE FUNCTION cuenta_anular_codigos() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM codigo_acceso WHERE cuenta_id = NEW.id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION cuenta_anular_codigos() FROM PUBLIC;
CREATE TRIGGER cuenta_20_anular_codigos AFTER UPDATE OF contrasena_hash ON cuenta
  FOR EACH ROW WHEN (NEW.contrasena_hash IS DISTINCT FROM OLD.contrasena_hash)
  EXECUTE FUNCTION cuenta_anular_codigos();

-- Identifica la cuenta de una persona autenticada por Google. La API crea la
-- sesión en la misma transacción, con la fila de la cuenta bloqueada.
-- resultado: existente | creada | vinculada | recuperada | no_vinculable.
CREATE FUNCTION app_google_entrar(sub text, correo citext, nombre_google text, autoritativo boolean)
RETURNS TABLE (usuario_id uuid, hash_vigente text, resultado text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  destino cuenta%ROWTYPE;
BEGIN
  -- Serializa las entradas simultáneas de la misma identidad.
  PERFORM pg_advisory_xact_lock(hashtextextended('identidad_google:' || sub, 0));

  SELECT c.* INTO destino
    FROM cuenta c JOIN identidad_google g ON g.cuenta_id = c.id
   WHERE g.sujeto = sub
     FOR UPDATE OF c;
  -- Se comprueba de nuevo: pudo desenlazarse mientras se esperaba el bloqueo.
  IF FOUND AND EXISTS (SELECT 1 FROM identidad_google g WHERE g.sujeto = sub AND g.cuenta_id = destino.id) THEN
    RETURN QUERY SELECT destino.id, destino.contrasena_hash, 'existente'::text;
    RETURN;
  END IF;

  INSERT INTO cuenta (email, nombre, email_verificado_en)
  VALUES (correo, nombre_google, CASE WHEN autoritativo THEN now() END)
  ON CONFLICT (email) DO NOTHING
  RETURNING * INTO destino;
  IF FOUND THEN
    INSERT INTO identidad_google (sujeto, cuenta_id) VALUES (sub, destino.id);
    RETURN QUERY SELECT destino.id, NULL::text, 'creada'::text;
    RETURN;
  END IF;

  SELECT c.* INTO destino FROM cuenta c WHERE c.email = correo FOR UPDATE;
  IF NOT FOUND OR autoritativo IS NOT TRUE THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, 'no_vinculable'::text;
    RETURN;
  END IF;

  IF destino.email_verificado_en IS NOT NULL THEN
    INSERT INTO identidad_google (sujeto, cuenta_id) VALUES (sub, destino.id)
    ON CONFLICT (cuenta_id) DO NOTHING;
    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::uuid, NULL::text, 'no_vinculable'::text;
      RETURN;
    END IF;
    RETURN QUERY SELECT destino.id, destino.contrasena_hash, 'vinculada'::text;
    RETURN;
  END IF;

  UPDATE cuenta c SET contrasena_hash = NULL, email_verificado_en = now(), nombre = nombre_google WHERE c.id = destino.id;
  DELETE FROM sesion s WHERE s.usuario_id = destino.id;
  DELETE FROM recuperacion_contrasena r WHERE r.cuenta_id = destino.id;
  DELETE FROM codigo_acceso k WHERE k.cuenta_id = destino.id;
  DELETE FROM identidad_google g WHERE g.cuenta_id = destino.id;
  INSERT INTO identidad_google (sujeto, cuenta_id) VALUES (sub, destino.id);
  RETURN QUERY SELECT destino.id, NULL::text, 'recuperada'::text;
END;
$$;

-- Código de un solo uso para la app móvil.
CREATE FUNCTION app_codigo_acceso_crear(hash bytea, cuenta uuid, reto_pkce bytea) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  -- SKIP LOCKED: dos purgas simultáneas no se esperan entre sí.
  DELETE FROM codigo_acceso WHERE codigo_hash IN (
    SELECT k.codigo_hash FROM codigo_acceso k WHERE k.expira_en <= now() FOR UPDATE SKIP LOCKED
  );
  INSERT INTO codigo_acceso (codigo_hash, cuenta_id, reto, expira_en)
  VALUES (hash, cuenta, reto_pkce, now() + codigo_acceso_vigencia());
$$;

-- Gasta el código. Con un reto equivocado también se gasta, y no devuelve filas.
CREATE FUNCTION app_codigo_acceso_canjear(hash bytea, reto_pkce bytea)
RETURNS TABLE (usuario_id uuid, hash_vigente text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  destino cuenta%ROWTYPE;
  valido boolean;
BEGIN
  SELECT c.* INTO destino
    FROM cuenta c JOIN codigo_acceso k ON k.cuenta_id = c.id
   WHERE k.codigo_hash = hash
     FOR UPDATE OF c;
  DELETE FROM codigo_acceso k
   WHERE k.codigo_hash = hash
  RETURNING k.reto = reto_pkce AND k.expira_en > now() INTO valido;
  IF valido THEN
    RETURN QUERY SELECT destino.id, destino.contrasena_hash;
  END IF;
END;
$$;

-- Restablecer la contraseña bloquea primero la cuenta y desenlaza una identidad
-- de Google que nunca probó la posesión del correo.
CREATE OR REPLACE FUNCTION app_recuperacion_consumir(hash bytea, nuevo_hash text)
RETURNS TABLE (id uuid, email citext)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  destino uuid;
BEGIN
  SELECT r.cuenta_id INTO destino FROM recuperacion_contrasena r WHERE r.token_hash = hash;
  PERFORM 1 FROM cuenta c WHERE c.id = destino FOR UPDATE;
  DELETE FROM recuperacion_contrasena r
   WHERE r.token_hash = hash AND r.expira_en > now();
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Una identidad de Google enlazada sin prueba de posesión del correo pudo
  -- ponerla otra persona: se va con sus sesiones.
  DELETE FROM identidad_google g USING cuenta c
   WHERE g.cuenta_id = destino AND c.id = destino AND c.email_verificado_en IS NULL;

  UPDATE cuenta c
     SET contrasena_hash = nuevo_hash,
         email_verificado_en = coalesce(c.email_verificado_en, now())
   WHERE c.id = destino;
  DELETE FROM sesion s WHERE s.usuario_id = destino;
  DELETE FROM recuperacion_contrasena r WHERE r.cuenta_id = destino;

  RETURN QUERY SELECT c.id, c.email FROM cuenta c WHERE c.id = destino;
END;
$$;

REVOKE ALL ON FUNCTION app_google_entrar(text, citext, text, boolean), app_codigo_acceso_crear(bytea, uuid, bytea),
  app_codigo_acceso_canjear(bytea, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_google_entrar(text, citext, text, boolean), app_codigo_acceso_crear(bytea, uuid, bytea),
  app_codigo_acceso_canjear(bytea, bytea) TO carrousel_app;

-- Down Migration
CREATE OR REPLACE FUNCTION app_recuperacion_consumir(hash bytea, nuevo_hash text)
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
DROP FUNCTION app_codigo_acceso_canjear(bytea, bytea);
DROP FUNCTION app_codigo_acceso_crear(bytea, uuid, bytea);
DROP FUNCTION app_google_entrar(text, citext, text, boolean);
DROP TRIGGER cuenta_20_anular_codigos ON cuenta;
DROP FUNCTION cuenta_anular_codigos();
DROP FUNCTION codigo_acceso_vigencia();
DROP TABLE codigo_acceso;
DROP TABLE identidad_google;
