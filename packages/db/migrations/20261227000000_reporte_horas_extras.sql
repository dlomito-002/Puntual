-- Up Migration
-- Fase 6b: reporte de horas extras (C8).

-- El reporte pide las de un periodo, por su fecha de inicio.
CREATE INDEX solicitud_reporte_idx ON solicitud_horas_extras (empresa_id, inicio);

-- Quién revisó cada una de las solicitudes visibles. Puede ser un admin de un centro superior,
-- y entonces la política de perfil lo oculta. Las no revisadas no salen.
CREATE FUNCTION app_solicitudes_revisor(ids uuid[]) RETURNS TABLE (solicitud_id uuid, revisor text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id, p.nombre_completo::text
    FROM solicitud_horas_extras s
    JOIN perfil p ON p.id = s.revisado_por
   WHERE s.id = ANY (ids) AND s.empleado_id IN (SELECT app_personas_en_alcance())
$$;

REVOKE ALL ON FUNCTION app_solicitudes_revisor(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_solicitudes_revisor(uuid[]) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_solicitudes_revisor(uuid[]);
DROP INDEX solicitud_reporte_idx;
