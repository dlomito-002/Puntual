-- Up Migration
-- Fase 2b: una sesión solo nace de una credencial vigente (A1, A3).
--
-- El login verifica la contraseña en la API y crea la sesión en otra
-- transacción. Si entre ambas se restablece o cambia la contraseña, la sesión
-- sobreviviría al cierre de sesiones (p. ej. la de quien registró antes un
-- correo ajeno). Ahora app_sesion_crear recibe el hash que se verificó, bloquea
-- la cuenta y solo crea la sesión si ese hash sigue siendo el vigente. Quien
-- cambia la contraseña toma el mismo bloqueo de fila con su UPDATE.

DROP FUNCTION app_sesion_crear(bytea, uuid, interval);

CREATE FUNCTION app_sesion_crear(hash bytea, usuario uuid, vigencia interval, hash_verificado text)
RETURNS timestamptz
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

  PERFORM 1 FROM cuenta c
   WHERE c.id = usuario AND c.contrasena_hash IS NOT DISTINCT FROM hash_verificado
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'la credencial verificada ya no es la vigente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'sesion_credencial_vigente';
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

REVOKE ALL ON FUNCTION app_sesion_crear(bytea, uuid, interval, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_sesion_crear(bytea, uuid, interval, text) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_sesion_crear(bytea, uuid, interval, text);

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

REVOKE ALL ON FUNCTION app_sesion_crear(bytea, uuid, interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_sesion_crear(bytea, uuid, interval) TO carrousel_app;
