-- Up Migration
-- Alcance de parques (decisión confirmada el 2026-12-16):
--   · empleado: solo los parques donde su CECO está habilitado y activo
--     (como principal o como adicional); nada de su subárbol;
--   · admin: además, los parques cuyo centro principal está en su subárbol.

CREATE FUNCTION app_parque_en_alcance(parque uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM app_contexto() ctx
      JOIN parque p ON p.id = parque AND p.empresa_id = ctx.empresa_id
     WHERE EXISTS (
             SELECT 1 FROM parque_centro pc
              WHERE pc.parque_id = p.id AND pc.centro_costo_id = ctx.centro_costo_id AND pc.activo
           )
        OR (ctx.rol = 'admin' AND app_centro_en_subarbol(p.centro_costo_id))
  )
$$;
REVOKE ALL ON FUNCTION app_parque_en_alcance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_parque_en_alcance(uuid) TO carrousel_app;

-- ¿El centro está habilitado y activo en algún parque activo del alcance?
CREATE OR REPLACE FUNCTION app_centro_habilitado_en_alcance(centro uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM parque_centro pc
      JOIN parque p ON p.id = pc.parque_id AND p.activo
     WHERE pc.centro_costo_id = centro
       AND pc.activo
       AND app_parque_en_alcance(p.id)
  )
$$;

DROP POLICY parque_leer ON parque;
CREATE POLICY parque_leer ON parque FOR SELECT TO carrousel_app
  USING (app_parque_en_alcance(id));

-- Down Migration
DROP POLICY parque_leer ON parque;
CREATE POLICY parque_leer ON parque FOR SELECT TO carrousel_app
  USING (app_centro_en_subarbol(centro_costo_id));

CREATE OR REPLACE FUNCTION app_centro_habilitado_en_alcance(centro uuid) RETURNS boolean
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

DROP FUNCTION app_parque_en_alcance(uuid);
