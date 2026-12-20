-- Up Migration
-- Fase 5d: configuración de la empresa (C7): zona horaria y umbral de precisión del GPS.
--
-- * Puede cambiarla cualquier admin de la empresa (doc 03): no depende del subárbol.
-- * Los valores que valen los deciden las restricciones de la tabla.
-- * No altera lo ya marcado: cada jornada guarda los instantes de su horario (RN-19).

-- NULL: ese valor se queda como está. Así dos admins no se pisan lo que no tocaron.
CREATE FUNCTION app_empresa_configurar(zona text, precision_gps integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM perfil p
   WHERE p.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     FOR NO KEY UPDATE;
  -- Después del bloqueo: pudo dejar de ser admin mientras se esperaba.
  IF NOT app_es_admin() THEN
    RAISE EXCEPTION 'C7: solo un admin cambia la configuración de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'empresa_solo_admin';
  END IF;

  UPDATE empresa e
     SET zona_horaria = COALESCE(zona, e.zona_horaria),
         gps_precision_maxima_metros = COALESCE(precision_gps, e.gps_precision_maxima_metros)
   WHERE e.id = (SELECT ctx.empresa_id FROM app_contexto() ctx)
     AND (COALESCE(zona, e.zona_horaria), COALESCE(precision_gps, e.gps_precision_maxima_metros))
         IS DISTINCT FROM (e.zona_horaria, e.gps_precision_maxima_metros);
END;
$$;

-- RNF-14: la zona horaria cambia las horas que ve toda la empresa. No es de ninguna persona.
CREATE FUNCTION empresa_avisar_cambio() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_notify('carrousel_cambios',
    jsonb_build_object('tema', 'empresa', 'persona', NULL, 'empresa', NEW.id)::text);
  RETURN NULL;
END;
$$;
CREATE TRIGGER empresa_90_avisar AFTER UPDATE ON empresa
  FOR EACH ROW EXECUTE FUNCTION empresa_avisar_cambio();

-- RP-05: la inversa de la política empresa_leer.
CREATE FUNCTION app_lectores_de_empresa(empresa_cambiada uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id
    FROM perfil p JOIN empresa e ON e.id = p.empresa_id AND e.activa
   WHERE p.empresa_id = empresa_cambiada AND p.activo
$$;

REVOKE ALL ON FUNCTION app_empresa_configurar(text, integer), empresa_avisar_cambio(),
  app_lectores_de_empresa(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_empresa_configurar(text, integer), app_lectores_de_empresa(uuid) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_lectores_de_empresa(uuid);
DROP TRIGGER empresa_90_avisar ON empresa;
DROP FUNCTION empresa_avisar_cambio();
DROP FUNCTION app_empresa_configurar(text, integer);
