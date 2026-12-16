-- Up Migration
-- Fase 1b: rol de la aplicación y seguridad por fila (docs/03-roles-y-permisos.md).
--
-- Modelo:
--   * carrousel_app es un rol de grupo SIN login, que no es dueño de nada, ni
--     superusuario, ni salta RLS. En cada entorno se crea un usuario de login
--     miembro de él, p. ej.:  CREATE ROLE carrousel_api LOGIN PASSWORD '…' IN ROLE carrousel_app;
--   * La API fija, por transacción, solo app.usuario_id (set_config(…, true)).
--     Empresa, rol y centro NO se toman de la sesión: se leen del perfil
--     vigente en cada consulta (RNF-03, RP-03). Ante cualquier duda → nada (RP-01).
--   * RP-01 / RNF-04: sin GRANT no hay permiso. En esta fase la app solo LEE;
--     las escrituras se concederán por tabla y columna en sus fases.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'carrousel_app') THEN
    CREATE ROLE carrousel_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END;
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO carrousel_app;

-- ── Contexto de la petición ────────────────────────────────────────────────
-- SECURITY DEFINER: lee perfil/empresa/centro sin pasar por sus propias
-- políticas (evita recursión). Solo devuelve datos de la persona en curso.
-- Vacío si: no hay identidad, el perfil no existe o está inactivo, o la
-- empresa está inactiva (RP-02, RN-03).
CREATE FUNCTION app_contexto()
RETURNS TABLE (usuario_id uuid, empresa_id uuid, centro_costo_id uuid, rol text, ruta ltree)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, p.empresa_id, p.centro_costo_id, p.rol, c.ruta
    FROM perfil p
    JOIN empresa e      ON e.id = p.empresa_id AND e.activa
    JOIN centro_costo c ON c.id = p.centro_costo_id
   WHERE p.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     AND p.activo
$$;

-- ¿El centro está en el subárbol del centro de la persona en curso?
-- Para un admin es su alcance de gestión; para cualquiera, el alcance de sus parques.
CREATE FUNCTION app_centro_en_subarbol(centro uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM app_contexto() ctx
      JOIN centro_costo c ON c.id = centro AND c.empresa_id = ctx.empresa_id
     WHERE c.ruta <@ ctx.ruta
  )
$$;

CREATE FUNCTION app_es_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM app_contexto() WHERE rol = 'admin')
$$;

-- ¿El centro está habilitado y activo en algún parque activo del alcance?
-- (Lo necesita cualquiera para imputar horas: B3 / RN-23.)
CREATE FUNCTION app_centro_habilitado_en_alcance(centro uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM parque_centro pc
      JOIN parque p ON p.id = pc.parque_id AND p.activo
     WHERE pc.centro_costo_id = centro
       AND pc.activo
       AND app_centro_en_subarbol(p.centro_costo_id)
  )
$$;

REVOKE ALL ON FUNCTION app_contexto(), app_centro_en_subarbol(uuid), app_es_admin(),
  app_centro_habilitado_en_alcance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_contexto(), app_centro_en_subarbol(uuid), app_es_admin(),
  app_centro_habilitado_en_alcance(uuid) TO carrousel_app;

-- ── RLS forzada en todas las tablas de negocio ────────────────────────────
ALTER TABLE empresa       ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE centro_costo  ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE puesto        ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE perfil        ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE parque        ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE parque_centro ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

GRANT SELECT ON empresa, centro_costo, puesto, perfil, parque, parque_centro TO carrousel_app;

-- Empresa: la propia.
CREATE POLICY empresa_leer ON empresa FOR SELECT TO carrousel_app
  USING (id = (SELECT empresa_id FROM app_contexto()));

-- Puestos: catálogo de la propia empresa.
CREATE POLICY puesto_leer ON puesto FOR SELECT TO carrousel_app
  USING (empresa_id = (SELECT empresa_id FROM app_contexto()));

-- Perfiles: el propio; un admin, además, los de su subárbol.
CREATE POLICY perfil_leer ON perfil FOR SELECT TO carrousel_app
  USING (
    id = (SELECT usuario_id FROM app_contexto())
    OR (app_es_admin() AND app_centro_en_subarbol(centro_costo_id))
  );

-- Centros: el propio; los habilitados en parques del alcance; un admin, su subárbol.
CREATE POLICY centro_costo_leer ON centro_costo FOR SELECT TO carrousel_app
  USING (
    id = (SELECT centro_costo_id FROM app_contexto())
    OR (app_es_admin() AND app_centro_en_subarbol(id))
    OR app_centro_habilitado_en_alcance(id)
  );

-- Parques: aquellos cuyo centro principal está en el subárbol de la persona.
CREATE POLICY parque_leer ON parque FOR SELECT TO carrousel_app
  USING (app_centro_en_subarbol(centro_costo_id));

-- CECO por parque: los de los parques visibles.
CREATE POLICY parque_centro_leer ON parque_centro FOR SELECT TO carrousel_app
  USING (EXISTS (SELECT 1 FROM parque p WHERE p.id = parque_id));

-- Down Migration
DROP POLICY parque_centro_leer ON parque_centro;
DROP POLICY parque_leer ON parque;
DROP POLICY centro_costo_leer ON centro_costo;
DROP POLICY perfil_leer ON perfil;
DROP POLICY puesto_leer ON puesto;
DROP POLICY empresa_leer ON empresa;
ALTER TABLE parque_centro NO FORCE ROW LEVEL SECURITY, DISABLE ROW LEVEL SECURITY;
ALTER TABLE parque        NO FORCE ROW LEVEL SECURITY, DISABLE ROW LEVEL SECURITY;
ALTER TABLE perfil        NO FORCE ROW LEVEL SECURITY, DISABLE ROW LEVEL SECURITY;
ALTER TABLE puesto        NO FORCE ROW LEVEL SECURITY, DISABLE ROW LEVEL SECURITY;
ALTER TABLE centro_costo  NO FORCE ROW LEVEL SECURITY, DISABLE ROW LEVEL SECURITY;
ALTER TABLE empresa       NO FORCE ROW LEVEL SECURITY, DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON empresa, centro_costo, puesto, perfil, parque, parque_centro FROM carrousel_app;
DROP FUNCTION app_centro_habilitado_en_alcance(uuid);
DROP FUNCTION app_es_admin();
DROP FUNCTION app_centro_en_subarbol(uuid);
DROP FUNCTION app_contexto();
REVOKE USAGE ON SCHEMA public FROM carrousel_app;
-- El rol carrousel_app es de todo el clúster: se conserva (puede tener miembros).
