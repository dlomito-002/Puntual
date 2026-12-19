-- Up Migration
-- Fase 4b: avisos de cambios en tiempo real (RNF-14, RP-05).
--
-- * Cada cambio confirmado en jornadas, solicitudes o altas se anuncia en el
--   canal carrousel_cambios con su tema, la persona y la empresa: nunca con datos.
-- * La API escucha el canal y pregunta aquí quién puede leerlo en ese momento.
--   Solo a esas personas les dice que algo cambió; lo demás lo vuelven a pedir.

-- Argumentos: el tema y la columna con la persona.
CREATE FUNCTION avisar_cambio() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  fila jsonb := to_jsonb(COALESCE(NEW, OLD));
BEGIN
  PERFORM pg_notify('carrousel_cambios', jsonb_build_object(
    'tema', TG_ARGV[0], 'persona', fila -> TG_ARGV[1], 'empresa', fila -> 'empresa_id')::text);
  RETURN NULL;
END;
$$;
CREATE TRIGGER jornada_90_avisar AFTER INSERT OR UPDATE ON jornada
  FOR EACH ROW EXECUTE FUNCTION avisar_cambio('jornadas', 'empleado_id');
CREATE TRIGGER solicitud_90_avisar AFTER INSERT OR UPDATE ON solicitud_horas_extras
  FOR EACH ROW EXECUTE FUNCTION avisar_cambio('solicitudes', 'empleado_id');
CREATE TRIGGER registro_pendiente_90_avisar AFTER INSERT OR UPDATE OR DELETE ON registro_pendiente
  FOR EACH ROW EXECUTE FUNCTION avisar_cambio('altas', 'cuenta_id');

-- Quién puede leer ahora lo que cuelga de una persona: la inversa de app_personas_en_alcance().
CREATE FUNCTION app_lectores_de_persona(persona uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT lector.id
    FROM perfil p
    JOIN empresa e         ON e.id = p.empresa_id AND e.activa
    JOIN centro_costo c    ON c.id = p.centro_costo_id
    JOIN perfil lector     ON lector.empresa_id = p.empresa_id AND lector.activo
    JOIN centro_costo suyo ON suyo.id = lector.centro_costo_id
   WHERE p.id = persona
     AND (lector.id = p.id OR (lector.rol = 'admin' AND c.ruta <@ suyo.ruta))
$$;

-- Quien pidió el alta y los admins de la empresa, que la ven mientras está
-- pendiente. También se enteran de que se resolvió: deja de estar en su bandeja.
CREATE FUNCTION app_lectores_de_alta(cuenta uuid, empresa_destino uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT cuenta
  UNION
  SELECT p.id
    FROM perfil p JOIN empresa e ON e.id = p.empresa_id AND e.activa
   WHERE p.empresa_id = empresa_destino AND p.rol = 'admin' AND p.activo
$$;

-- Un canal abierto dura horas: la API comprueba de vez en cuando, en una sola
-- consulta, qué sesiones de las conectadas siguen vivas.
CREATE FUNCTION app_sesiones_vigentes(hashes bytea[]) RETURNS SETOF bytea
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.token_hash FROM sesion s WHERE s.token_hash = ANY (hashes) AND s.expira_en > now()
$$;

REVOKE ALL ON FUNCTION avisar_cambio(), app_lectores_de_persona(uuid), app_lectores_de_alta(uuid, uuid),
  app_sesiones_vigentes(bytea[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_lectores_de_persona(uuid), app_lectores_de_alta(uuid, uuid),
  app_sesiones_vigentes(bytea[]) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_sesiones_vigentes(bytea[]);
DROP FUNCTION app_lectores_de_alta(uuid, uuid);
DROP FUNCTION app_lectores_de_persona(uuid);
DROP TRIGGER registro_pendiente_90_avisar ON registro_pendiente;
DROP TRIGGER solicitud_90_avisar ON solicitud_horas_extras;
DROP TRIGGER jornada_90_avisar ON jornada;
DROP FUNCTION avisar_cambio();
