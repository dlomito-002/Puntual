-- Up Migration
-- Fase 1c: sesiones del servidor y estado de acceso (RP-03, RNF-03, RNF-06, A5).
--
-- * El token de sesión nunca se guarda: solo su SHA-256 (token_hash).
-- * La sesión guarda los datos de autorización con los que se emitió
--   (empresa, rol, centro). La API los compara en cada petición con el perfil
--   vigente y deniega si no coinciden (RP-03, paso 4).
-- * La app no tiene acceso a la tabla: solo a funciones acotadas.
-- * La creación de sesiones (login) llega en la Fase 2.

CREATE TABLE sesion (
  token_hash      bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  usuario_id      uuid NOT NULL,
  empresa_id      uuid,
  rol             text CHECK (rol IN ('empleado', 'admin')),
  centro_costo_id uuid,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  expira_en       timestamptz NOT NULL,
  CHECK (expira_en > creado_en)
);
CREATE INDEX sesion_usuario_idx ON sesion (usuario_id);
CREATE INDEX sesion_expira_idx ON sesion (expira_en);

ALTER TABLE sesion ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

CREATE FUNCTION app_sesion_validar(hash bytea)
RETURNS TABLE (usuario_id uuid, empresa_id uuid, rol text, centro_costo_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.usuario_id, s.empresa_id, s.rol, s.centro_costo_id
    FROM sesion s
   WHERE s.token_hash = hash
     AND s.expira_en > now()
$$;

CREATE FUNCTION app_sesion_revocar(hash bytea) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM sesion WHERE token_hash = hash
$$;

-- Estado de acceso de la identidad en curso, para el enrutado inicial (A5).
CREATE FUNCTION app_estado_acceso() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH yo AS (SELECT nullif(current_setting('app.usuario_id', true), '')::uuid AS id)
  SELECT CASE
           WHEN yo.id IS NULL THEN 'sin_sesion'
           WHEN p.id IS NULL  THEN 'sin_perfil'
           WHEN NOT e.activa  THEN 'empresa_inactiva'
           WHEN NOT p.activo  THEN 'perfil_inactivo'
           ELSE 'activo'
         END
    FROM yo
    LEFT JOIN perfil p  ON p.id = yo.id
    LEFT JOIN empresa e ON e.id = p.empresa_id
$$;

REVOKE ALL ON FUNCTION app_sesion_validar(bytea), app_sesion_revocar(bytea), app_estado_acceso() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_sesion_validar(bytea), app_sesion_revocar(bytea), app_estado_acceso() TO carrousel_app;

-- Down Migration
DROP FUNCTION app_estado_acceso();
DROP FUNCTION app_sesion_revocar(bytea);
DROP FUNCTION app_sesion_validar(bytea);
DROP TABLE sesion;
