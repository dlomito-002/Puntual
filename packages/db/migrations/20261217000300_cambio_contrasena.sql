-- Up Migration
-- Fase 2c: cambiar la contraseña exige que la sesión y la contraseña verificada
-- sigan vigentes (A3).
--
-- La API verifica la contraseña actual y la cambia en otra transacción. Si entre
-- ambas la persona dueña del correo recupera la cuenta (por correo o con Google),
-- quien la registró antes podía imponer su contraseña a la cuenta recuperada.

DROP FUNCTION app_cambiar_mi_contrasena(text, bytea);

CREATE FUNCTION app_cambiar_mi_contrasena(nuevo_hash text, conservar bytea, hash_verificado text) RETURNS void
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
  PERFORM 1 FROM cuenta c
   WHERE c.id = yo AND c.contrasena_hash = hash_verificado
     FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM sesion s WHERE s.token_hash = conservar AND s.usuario_id = yo AND s.expira_en > now()
  ) THEN
    RAISE EXCEPTION 'la credencial verificada ya no es la vigente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'sesion_credencial_vigente';
  END IF;
  UPDATE cuenta SET contrasena_hash = nuevo_hash WHERE id = yo;
  DELETE FROM sesion WHERE usuario_id = yo AND token_hash <> conservar;
END;
$$;

REVOKE ALL ON FUNCTION app_cambiar_mi_contrasena(text, bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_cambiar_mi_contrasena(text, bytea, text) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_cambiar_mi_contrasena(text, bytea, text);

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

REVOKE ALL ON FUNCTION app_cambiar_mi_contrasena(text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_cambiar_mi_contrasena(text, bytea) TO carrousel_app;
