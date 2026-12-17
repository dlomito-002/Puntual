-- Up Migration
-- Fase 2a: cuentas de acceso, login con correo y contraseña (A1, A2, A3, RNF-08).
--
-- * cuenta guarda la identidad y el hash argon2id. La contraseña se verifica en
--   la API; la base de datos solo acepta hashes argon2id, nunca texto en claro.
-- * perfil.id es la identidad de la cuenta (FK). Los datos de autorización
--   siguen en perfil, que solo escribe el sistema (RNF-08).
-- * La app no toca la tabla: solo funciones acotadas. Las que actúan sobre "mi"
--   cuenta toman la identidad de app.usuario_id, nunca de un parámetro.

CREATE TABLE cuenta (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL UNIQUE
                    CONSTRAINT cuenta_email_normalizado CHECK (
                      email::text <> ''
                      AND email::text = btrim(email::text)
                      AND email::text = lower(email::text)
                      AND email::text = normalize(email::text, NFC)
                      AND email::text !~ '[[:cntrl:][:space:]]'
                    ),
  nombre          citext NOT NULL CHECK (char_length(btrim(nombre::text)) BETWEEN 1 AND 160),
  contrasena_hash text CONSTRAINT cuenta_contrasena_argon2id CHECK (contrasena_hash LIKE '$argon2id$%'),
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid
);
CREATE TRIGGER cuenta_00_auditoria BEFORE INSERT OR UPDATE ON cuenta
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();
ALTER TABLE cuenta ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- Datos previos: cada perfil obtiene su cuenta (sin contraseña) y se descartan
-- las sesiones de identidades inexistentes.
INSERT INTO cuenta (id, email, nombre)
SELECT id, lower(btrim(email::text)), nombre_completo FROM perfil
ON CONFLICT DO NOTHING;
DELETE FROM sesion s WHERE NOT EXISTS (SELECT 1 FROM cuenta c WHERE c.id = s.usuario_id);

ALTER TABLE perfil ADD CONSTRAINT perfil_cuenta_fkey FOREIGN KEY (id) REFERENCES cuenta (id);
ALTER TABLE sesion ADD CONSTRAINT sesion_cuenta_fkey
  FOREIGN KEY (usuario_id) REFERENCES cuenta (id) ON DELETE CASCADE;

-- Vigencia máxima de una sesión.
CREATE FUNCTION sesion_vigencia_maxima() RETURNS interval
LANGUAGE sql IMMUTABLE AS $$ SELECT interval '90 days' $$;

-- Sesiones vivas por cuenta: al superarlo se borran las más antiguas.
CREATE FUNCTION sesiones_maximas_por_cuenta() RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT 10 $$;

-- A2: crea una cuenta sin perfil.
CREATE FUNCTION app_cuenta_crear(email citext, nombre text, contrasena_hash text) RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO cuenta (email, nombre, contrasena_hash) VALUES (email, nombre, contrasena_hash) RETURNING id
$$;

-- A1: identidad y hash para verificar la contraseña en la API.
CREATE FUNCTION app_cuenta_credenciales(correo citext)
RETURNS TABLE (id uuid, contrasena_hash text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.contrasena_hash FROM cuenta c WHERE c.email = correo
$$;

-- Crea una sesión con los datos de autorización del perfil vigente (o vacíos si
-- la cuenta aún no tiene perfil, A5), limpia las caducadas de esa cuenta y
-- conserva solo las más recientes.
CREATE FUNCTION app_sesion_crear(hash bytea, usuario uuid, vigencia interval) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caduca timestamptz;
BEGIN
  IF vigencia IS NULL OR vigencia <= interval '0' OR vigencia > sesion_vigencia_maxima() THEN
    RAISE EXCEPTION 'la vigencia de la sesión debe estar entre 0 y %', sesion_vigencia_maxima()
      USING ERRCODE = 'check_violation', CONSTRAINT = 'sesion_vigencia';
  END IF;

  DELETE FROM sesion WHERE usuario_id = usuario AND expira_en <= now();

  caduca := now() + vigencia;
  INSERT INTO sesion (token_hash, usuario_id, empresa_id, rol, centro_costo_id, expira_en)
  SELECT hash, usuario, p.empresa_id, p.rol, p.centro_costo_id, caduca
    FROM (SELECT usuario AS id) u
    LEFT JOIN perfil p ON p.id = u.id;

  DELETE FROM sesion
   WHERE token_hash IN (
     SELECT token_hash FROM sesion
      WHERE usuario_id = usuario
      ORDER BY creado_en DESC
     OFFSET sesiones_maximas_por_cuenta()
   );
  RETURN caduca;
END;
$$;

-- A3: hash de la cuenta en curso, para verificar la contraseña actual.
CREATE FUNCTION app_mi_contrasena_hash() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT contrasena_hash FROM cuenta
   WHERE id = nullif(current_setting('app.usuario_id', true), '')::uuid
$$;

-- A3: cambia la contraseña de la cuenta en curso y cierra sus demás sesiones.
CREATE FUNCTION app_cambiar_mi_contrasena(nuevo_hash text, conservar bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
BEGIN
  IF yo IS NULL THEN
    RAISE EXCEPTION 'no hay una cuenta en curso'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'cuenta_en_curso';
  END IF;
  UPDATE cuenta SET contrasena_hash = nuevo_hash WHERE id = yo;
  DELETE FROM sesion WHERE usuario_id = yo AND token_hash <> conservar;
END;
$$;

REVOKE ALL ON FUNCTION app_cuenta_crear(citext, text, text), app_cuenta_credenciales(citext),
  app_sesion_crear(bytea, uuid, interval), app_mi_contrasena_hash(), app_cambiar_mi_contrasena(text, bytea)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_cuenta_crear(citext, text, text), app_cuenta_credenciales(citext),
  app_sesion_crear(bytea, uuid, interval), app_mi_contrasena_hash(), app_cambiar_mi_contrasena(text, bytea)
  TO carrousel_app;

-- Down Migration
DROP FUNCTION app_cambiar_mi_contrasena(text, bytea);
DROP FUNCTION app_mi_contrasena_hash();
DROP FUNCTION app_sesion_crear(bytea, uuid, interval);
DROP FUNCTION app_cuenta_credenciales(citext);
DROP FUNCTION app_cuenta_crear(citext, text, text);
DROP FUNCTION sesiones_maximas_por_cuenta();
DROP FUNCTION sesion_vigencia_maxima();
ALTER TABLE sesion DROP CONSTRAINT sesion_cuenta_fkey;
ALTER TABLE perfil DROP CONSTRAINT perfil_cuenta_fkey;
DROP TABLE cuenta;
