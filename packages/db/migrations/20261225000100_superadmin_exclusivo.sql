-- Up Migration
-- Fase 5e: lo que solo puede un super admin: cambiar la configuración de la empresa (C7)
-- e invitar a otro super admin (C3).

CREATE FUNCTION app_es_superadmin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM app_contexto() WHERE rol = 'superadmin')
$$;

-- ── C7: configuración de la empresa ────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_empresa_configurar(zona text, precision_gps integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM perfil p
   WHERE p.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     FOR NO KEY UPDATE;
  -- Después del bloqueo: pudo dejar de ser super admin mientras se esperaba.
  IF NOT app_es_superadmin() THEN
    RAISE EXCEPTION 'C7: solo un super admin cambia la configuración de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'empresa_solo_superadmin';
  END IF;

  UPDATE empresa e
     SET zona_horaria = COALESCE(zona, e.zona_horaria),
         gps_precision_maxima_metros = COALESCE(precision_gps, e.gps_precision_maxima_metros)
   WHERE e.id = (SELECT ctx.empresa_id FROM app_contexto() ctx)
     AND (COALESCE(zona, e.zona_horaria), COALESCE(precision_gps, e.gps_precision_maxima_metros))
         IS DISTINCT FROM (e.zona_horaria, e.gps_precision_maxima_metros);
END;
$$;

-- ── C3: invitaciones ───────────────────────────────────────────────────────
-- Vale para quien invita ahora y para quien invitó: si lo degradan, sus invitaciones
-- de super admin dejan de valer.
CREATE FUNCTION admin_puede_invitar(admin uuid, rol_invitado text, centro uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT admin_alcanza_centro(admin, centro)
     AND (rol_invitado <> 'superadmin'
          OR EXISTS (SELECT 1 FROM perfil p WHERE p.id = admin AND p.rol = 'superadmin'))
$$;

ALTER TABLE invitacion
  DROP CONSTRAINT invitacion_rol_valido,
  ADD CONSTRAINT invitacion_rol_valido CHECK (rol IN ('empleado', 'admin', 'superadmin'));

CREATE OR REPLACE FUNCTION app_invitacion_crear(correo citext, nombre_invitado text, rol_invitado text, centro uuid, hash bytea) RETURNS TABLE(id uuid, expira timestamp with time zone, empresa text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
BEGIN
  SELECT * INTO yo FROM app_contexto() ctx WHERE rol_es_admin(ctx.rol);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RN-07: solo un admin activo puede invitar'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_solo_admin';
  END IF;
  IF NOT admin_alcanza_centro(yo.usuario_id, centro) THEN
    RAISE EXCEPTION 'C3: el centro no está en el subárbol de quien invita'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_centro_en_alcance';
  END IF;
  IF NOT admin_puede_invitar(yo.usuario_id, rol_invitado, centro) THEN
    RAISE EXCEPTION 'C3: solo un super admin puede invitar a otro'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_solo_superadmin';
  END IF;
  PERFORM invitacion_bloquear_correo(correo);
  IF EXISTS (SELECT 1 FROM perfil p LEFT JOIN cuenta c ON c.id = p.id WHERE p.email = correo OR c.email = correo) THEN
    RAISE EXCEPTION 'RN-10: ese correo ya tiene un perfil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_perfil_existente';
  END IF;

  DELETE FROM invitacion i
   WHERE i.email = correo AND i.aceptada_en IS NULL AND admin_puede_invitar(yo.usuario_id, i.rol, i.centro_costo_id);

  RETURN QUERY
  WITH nueva AS (
    INSERT INTO invitacion (empresa_id, centro_costo_id, rol, email, nombre, invitado_por, token_hash, expira_en)
    VALUES (yo.empresa_id, centro, rol_invitado, correo, nombre_invitado, yo.usuario_id, hash, now() + invitacion_vigencia())
    RETURNING invitacion.id, invitacion.expira_en
  )
  SELECT n.id, n.expira_en, e.nombre::text FROM nueva n JOIN empresa e ON e.id = yo.empresa_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_invitacion_anular(invitacion_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM invitacion i
   WHERE i.id = invitacion_id AND i.aceptada_en IS NULL
     AND admin_puede_invitar((SELECT ctx.usuario_id FROM app_contexto() ctx), i.rol, i.centro_costo_id);
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION app_invitacion_consultar(hash bytea) RETURNS TABLE(empresa text, email citext, nombre text, rol text, requiere_contrasena boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.nombre::text, i.email, i.nombre, i.rol,
         NOT EXISTS (SELECT 1 FROM cuenta c WHERE c.email = i.email AND c.email_verificado_en IS NOT NULL)
    FROM invitacion i JOIN empresa e ON e.id = i.empresa_id
   WHERE i.token_hash = hash AND i.aceptada_en IS NULL AND i.expira_en > now()
     AND admin_puede_invitar(i.invitado_por, i.rol, i.centro_costo_id)
$$;

CREATE OR REPLACE FUNCTION app_invitacion_aceptar(hash bytea, nuevo_hash text) RETURNS TABLE(usuario_id uuid, hash_vigente text, cuenta_previa boolean, email citext)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  inv invitacion%ROWTYPE;
  destino cuenta%ROWTYPE;
  previa boolean := true;
BEGIN
  SELECT * INTO inv FROM invitacion i WHERE i.token_hash = hash;
  PERFORM invitacion_bloquear_correo(inv.email);

  IF nuevo_hash IS NOT NULL AND inv.id IS NOT NULL THEN
    INSERT INTO cuenta (email, nombre, contrasena_hash, email_verificado_en)
    VALUES (inv.email, inv.nombre, nuevo_hash, now())
    ON CONFLICT ON CONSTRAINT cuenta_email_key DO NOTHING
    RETURNING * INTO destino;
    previa := NOT FOUND;
  END IF;
  IF previa THEN
    SELECT * INTO destino FROM cuenta c WHERE c.email = inv.email FOR UPDATE;
  END IF;

  -- Con la cuenta bloqueada: pudo aceptarse, anularse o caducar mientras tanto.
  SELECT * INTO inv FROM invitacion i
   WHERE i.token_hash = hash AND i.aceptada_en IS NULL AND i.expira_en > now()
     FOR UPDATE;
  -- Que no puedan degradar a quien invitó entre esta comprobación y el alta del perfil.
  PERFORM 1 FROM perfil p WHERE p.id = inv.invitado_por FOR SHARE;
  IF inv.id IS NULL OR NOT admin_puede_invitar(inv.invitado_por, inv.rol, inv.centro_costo_id) THEN
    RAISE EXCEPTION 'C3: la invitación no existe, caducó o ya no es válida'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_vigente';
  END IF;
  IF EXISTS (SELECT 1 FROM perfil p WHERE p.id = destino.id OR p.email = inv.email) THEN
    RAISE EXCEPTION 'RN-10: ese correo ya tiene un perfil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_perfil_existente';
  END IF;
  IF nuevo_hash IS NULL AND destino.email_verificado_en IS NULL THEN
    RAISE EXCEPTION 'C3: hay que elegir una contraseña para aceptar'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_contrasena_requerida';
  END IF;

  IF previa AND nuevo_hash IS NOT NULL THEN
    IF destino.email_verificado_en IS NULL THEN
      DELETE FROM identidad_google g WHERE g.cuenta_id = destino.id;
    END IF;
    UPDATE cuenta c
       SET contrasena_hash = nuevo_hash,
           nombre = CASE WHEN c.email_verificado_en IS NULL THEN inv.nombre::citext ELSE c.nombre END,
           email_verificado_en = coalesce(c.email_verificado_en, now())
     WHERE c.id = destino.id;
    DELETE FROM sesion s WHERE s.usuario_id = destino.id;
    DELETE FROM recuperacion_contrasena r WHERE r.cuenta_id = destino.id;
  END IF;

  INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo)
  VALUES (destino.id, inv.empresa_id, inv.centro_costo_id, inv.rol, inv.email, inv.nombre);
  UPDATE invitacion i SET aceptada_en = now() WHERE i.id = inv.id;
  -- RN-10: las demás invitaciones a ese correo ya no tienen sentido.
  DELETE FROM invitacion i WHERE i.email = inv.email AND i.aceptada_en IS NULL;

  RETURN QUERY SELECT c.id, c.contrasena_hash, previa, c.email FROM cuenta c WHERE c.id = destino.id;
END;
$$;

ALTER POLICY invitacion_leer ON invitacion
  USING (app_es_admin() AND app_centro_en_subarbol(centro_costo_id)
         AND (rol <> 'superadmin' OR app_es_superadmin()));

REVOKE ALL ON FUNCTION app_es_superadmin(), admin_puede_invitar(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_es_superadmin() TO carrousel_app;

-- Down Migration
-- Las pendientes se anulan: nadie quiso invitar a un admin.
DELETE FROM invitacion WHERE rol = 'superadmin' AND aceptada_en IS NULL;
UPDATE invitacion SET rol = 'admin' WHERE rol = 'superadmin';
ALTER TABLE invitacion
  DROP CONSTRAINT invitacion_rol_valido,
  ADD CONSTRAINT invitacion_rol_valido CHECK (rol IN ('empleado', 'admin'));

ALTER POLICY invitacion_leer ON invitacion
  USING (app_es_admin() AND app_centro_en_subarbol(centro_costo_id));

CREATE OR REPLACE FUNCTION app_empresa_configurar(zona text, precision_gps integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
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

CREATE OR REPLACE FUNCTION app_invitacion_crear(correo citext, nombre_invitado text, rol_invitado text, centro uuid, hash bytea) RETURNS TABLE(id uuid, expira timestamp with time zone, empresa text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
BEGIN
  SELECT * INTO yo FROM app_contexto() ctx WHERE ctx.rol = 'admin';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RN-07: solo un admin activo puede invitar'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_solo_admin';
  END IF;
  IF NOT admin_alcanza_centro(yo.usuario_id, centro) THEN
    RAISE EXCEPTION 'C3: el centro no está en el subárbol de quien invita'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_centro_en_alcance';
  END IF;
  PERFORM invitacion_bloquear_correo(correo);
  IF EXISTS (SELECT 1 FROM perfil p LEFT JOIN cuenta c ON c.id = p.id WHERE p.email = correo OR c.email = correo) THEN
    RAISE EXCEPTION 'RN-10: ese correo ya tiene un perfil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_perfil_existente';
  END IF;

  DELETE FROM invitacion i
   WHERE i.email = correo AND i.aceptada_en IS NULL AND app_centro_en_subarbol(i.centro_costo_id);

  RETURN QUERY
  WITH nueva AS (
    INSERT INTO invitacion (empresa_id, centro_costo_id, rol, email, nombre, invitado_por, token_hash, expira_en)
    VALUES (yo.empresa_id, centro, rol_invitado, correo, nombre_invitado, yo.usuario_id, hash, now() + invitacion_vigencia())
    RETURNING invitacion.id, invitacion.expira_en
  )
  SELECT n.id, n.expira_en, e.nombre::text FROM nueva n JOIN empresa e ON e.id = yo.empresa_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_invitacion_anular(invitacion_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM invitacion i
   WHERE i.id = invitacion_id AND i.aceptada_en IS NULL
     AND app_es_admin() AND app_centro_en_subarbol(i.centro_costo_id);
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION app_invitacion_consultar(hash bytea) RETURNS TABLE(empresa text, email citext, nombre text, rol text, requiere_contrasena boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.nombre::text, i.email, i.nombre, i.rol,
         NOT EXISTS (SELECT 1 FROM cuenta c WHERE c.email = i.email AND c.email_verificado_en IS NOT NULL)
    FROM invitacion i JOIN empresa e ON e.id = i.empresa_id
   WHERE i.token_hash = hash AND i.aceptada_en IS NULL AND i.expira_en > now()
     AND admin_alcanza_centro(i.invitado_por, i.centro_costo_id)
$$;

CREATE OR REPLACE FUNCTION app_invitacion_aceptar(hash bytea, nuevo_hash text) RETURNS TABLE(usuario_id uuid, hash_vigente text, cuenta_previa boolean, email citext)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  inv invitacion%ROWTYPE;
  destino cuenta%ROWTYPE;
  previa boolean := true;
BEGIN
  SELECT * INTO inv FROM invitacion i WHERE i.token_hash = hash;
  PERFORM invitacion_bloquear_correo(inv.email);

  IF nuevo_hash IS NOT NULL AND inv.id IS NOT NULL THEN
    INSERT INTO cuenta (email, nombre, contrasena_hash, email_verificado_en)
    VALUES (inv.email, inv.nombre, nuevo_hash, now())
    ON CONFLICT ON CONSTRAINT cuenta_email_key DO NOTHING
    RETURNING * INTO destino;
    previa := NOT FOUND;
  END IF;
  IF previa THEN
    SELECT * INTO destino FROM cuenta c WHERE c.email = inv.email FOR UPDATE;
  END IF;

  -- Con la cuenta bloqueada: pudo aceptarse, anularse o caducar mientras tanto.
  SELECT * INTO inv FROM invitacion i
   WHERE i.token_hash = hash AND i.aceptada_en IS NULL AND i.expira_en > now()
     FOR UPDATE;
  IF NOT FOUND OR NOT admin_alcanza_centro(inv.invitado_por, inv.centro_costo_id) THEN
    RAISE EXCEPTION 'C3: la invitación no existe, caducó o ya no es válida'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_vigente';
  END IF;
  IF EXISTS (SELECT 1 FROM perfil p WHERE p.id = destino.id OR p.email = inv.email) THEN
    RAISE EXCEPTION 'RN-10: ese correo ya tiene un perfil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_perfil_existente';
  END IF;
  IF nuevo_hash IS NULL AND destino.email_verificado_en IS NULL THEN
    RAISE EXCEPTION 'C3: hay que elegir una contraseña para aceptar'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_contrasena_requerida';
  END IF;

  IF previa AND nuevo_hash IS NOT NULL THEN
    IF destino.email_verificado_en IS NULL THEN
      DELETE FROM identidad_google g WHERE g.cuenta_id = destino.id;
    END IF;
    UPDATE cuenta c
       SET contrasena_hash = nuevo_hash,
           nombre = CASE WHEN c.email_verificado_en IS NULL THEN inv.nombre::citext ELSE c.nombre END,
           email_verificado_en = coalesce(c.email_verificado_en, now())
     WHERE c.id = destino.id;
    DELETE FROM sesion s WHERE s.usuario_id = destino.id;
    DELETE FROM recuperacion_contrasena r WHERE r.cuenta_id = destino.id;
  END IF;

  INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo)
  VALUES (destino.id, inv.empresa_id, inv.centro_costo_id, inv.rol, inv.email, inv.nombre);
  UPDATE invitacion i SET aceptada_en = now() WHERE i.id = inv.id;
  -- RN-10: las demás invitaciones a ese correo ya no tienen sentido.
  DELETE FROM invitacion i WHERE i.email = inv.email AND i.aceptada_en IS NULL;

  RETURN QUERY SELECT c.id, c.contrasena_hash, previa, c.email FROM cuenta c WHERE c.id = destino.id;
END;
$$;

DROP FUNCTION admin_puede_invitar(uuid, text, uuid);
DROP FUNCTION app_es_superadmin();
