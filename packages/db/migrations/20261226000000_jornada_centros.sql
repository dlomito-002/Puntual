-- Up Migration
-- Fase 6a: solicitar las horas extra de una jornada ya trabajada (B4).

-- RN-23: centros a los que se pueden imputar las horas de una jornada propia, primero el
-- principal. El lugar puede haber salido del alcance de la persona si la trasladaron después,
-- y aun así puede solicitarlas (app_solicitud_crear).
CREATE FUNCTION app_jornada_centros(jornada_id uuid) RETURNS TABLE (id uuid, codigo text, nombre text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.codigo::text, c.nombre::text
    FROM jornada j
    JOIN parque_centro pc ON pc.parque_id = j.parque_id AND pc.activo
    JOIN centro_costo c   ON c.id = pc.centro_costo_id
   WHERE j.id = jornada_id AND j.empleado_id = (SELECT ctx.usuario_id FROM app_contexto() ctx)
   ORDER BY pc.principal DESC, c.nombre, c.id
$$;

REVOKE ALL ON FUNCTION app_jornada_centros(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_jornada_centros(uuid) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_jornada_centros(uuid);
