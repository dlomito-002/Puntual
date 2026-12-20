-- Up Migration
-- Un admin al que degradan, trasladan o dan de baja mientras resuelve un alta o invita ya no lo
-- termina. Hasta ahora los roles solo cambiaban por SQL; con la fase 6c cambian desde la app.
--
-- * El permiso se comprueba antes de bloquear, para que quien no lo tiene no haga esperar a
--   nadie, y otra vez después, con el propio perfil bloqueado.
-- * Orden de bloqueo: el correo, la cuenta, el perfil de quien actúa y lo demás.

-- FOR SHARE: no puede cambiar hasta que termine, pero no estorba a otras altas o invitaciones suyas.
CREATE FUNCTION admin_fijar_perfil() RETURNS void
LANGUAGE sql VOLATILE
SET search_path = public, pg_temp
AS $$
  SELECT 1 FROM perfil p WHERE p.id = nullif(current_setting('app.usuario_id', true), '')::uuid FOR SHARE
$$;

-- ── C2: altas ──────────────────────────────────────────────────────────────
CREATE FUNCTION alta_exigir_permiso(centro uuid) RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT app_es_admin() THEN
    RAISE EXCEPTION 'RN-07: solo un admin activo puede resolver un alta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_solo_admin';
  END IF;
  IF NOT admin_alcanza_centro(nullif(current_setting('app.usuario_id', true), '')::uuid, centro) THEN
    RAISE EXCEPTION 'RN-11: el centro no está en el subárbol de quien aprueba'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_centro_en_alcance';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_alta_aprobar(alta uuid, centro uuid, puesto_catalogo uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
  reg registro_pendiente%ROWTYPE;
BEGIN
  PERFORM alta_exigir_permiso(centro);
  SELECT * INTO yo FROM app_contexto();
  IF puesto_catalogo IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM puesto p WHERE p.id = puesto_catalogo AND p.empresa_id = yo.empresa_id AND p.activo
  ) THEN
    RAISE EXCEPTION 'C2: el puesto no está en el catálogo de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_puesto_valido';
  END IF;

  SELECT * INTO reg FROM registro_pendiente r WHERE r.id = alta AND r.empresa_id = yo.empresa_id;
  PERFORM invitacion_bloquear_correo(reg.email);
  PERFORM 1 FROM cuenta c WHERE c.id = reg.cuenta_id FOR UPDATE;
  PERFORM admin_fijar_perfil();
  PERFORM alta_exigir_permiso(centro);
  -- Con la cuenta bloqueada: pudo resolverse, sustituirse o descartarse mientras tanto.
  UPDATE registro_pendiente r
     SET estado = 'aprobado', centro_costo_id = centro, puesto_id = puesto_catalogo,
         revisado_por = yo.usuario_id, revisado_en = now()
   WHERE r.id = alta AND r.empresa_id = yo.empresa_id AND r.estado = 'pendiente';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'C2: la solicitud ya no está pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_pendiente';
  END IF;

  INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo, puesto, puesto_id)
  VALUES (reg.cuenta_id, reg.empresa_id, centro, 'empleado', reg.email, reg.nombre_completo, reg.puesto, puesto_catalogo);
  -- A4: entra directo. Solo se completan sesiones que no tenían ningún privilegio (RP-03).
  UPDATE sesion s SET empresa_id = reg.empresa_id, rol = 'empleado', centro_costo_id = centro
   WHERE s.usuario_id = reg.cuenta_id AND s.empresa_id IS NULL;
  -- RN-10: las invitaciones a ese correo ya no tienen sentido.
  DELETE FROM invitacion i WHERE i.email = reg.email AND i.aceptada_en IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION app_alta_rechazar(alta uuid, motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
BEGIN
  PERFORM admin_fijar_perfil();
  SELECT * INTO yo FROM app_contexto() ctx WHERE rol_es_admin(ctx.rol);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RN-07: solo un admin activo puede resolver un alta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_solo_admin';
  END IF;
  UPDATE registro_pendiente r
     SET estado = 'rechazado', motivo_rechazo = motivo, revisado_por = yo.usuario_id, revisado_en = now()
   WHERE r.id = alta AND r.empresa_id = yo.empresa_id AND r.estado = 'pendiente';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'C2: la solicitud ya no está pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_pendiente';
  END IF;
END;
$$;

-- ── C3: invitaciones ───────────────────────────────────────────────────────
CREATE FUNCTION invitacion_exigir_permiso(rol_invitado text, centro uuid) RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
BEGIN
  IF NOT app_es_admin() THEN
    RAISE EXCEPTION 'RN-07: solo un admin activo puede invitar'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_solo_admin';
  END IF;
  IF NOT admin_alcanza_centro(yo, centro) THEN
    RAISE EXCEPTION 'C3: el centro no está en el subárbol de quien invita'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_centro_en_alcance';
  END IF;
  IF NOT admin_puede_invitar(yo, rol_invitado, centro) THEN
    RAISE EXCEPTION 'C3: solo un super admin puede invitar a otro'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitacion_solo_superadmin';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_invitacion_crear(correo citext, nombre_invitado text, rol_invitado text, centro uuid, hash bytea) RETURNS TABLE(id uuid, expira timestamp with time zone, empresa text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
BEGIN
  PERFORM invitacion_exigir_permiso(rol_invitado, centro);
  SELECT * INTO yo FROM app_contexto();
  PERFORM invitacion_bloquear_correo(correo);
  PERFORM admin_fijar_perfil();
  PERFORM invitacion_exigir_permiso(rol_invitado, centro);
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
  PERFORM admin_fijar_perfil();
  DELETE FROM invitacion i
   WHERE i.id = invitacion_id AND i.aceptada_en IS NULL
     AND admin_puede_invitar((SELECT ctx.usuario_id FROM app_contexto() ctx), i.rol, i.centro_costo_id);
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION admin_fijar_perfil(), alta_exigir_permiso(uuid), invitacion_exigir_permiso(text, uuid) FROM PUBLIC;

-- Down Migration
CREATE OR REPLACE FUNCTION app_alta_aprobar(alta uuid, centro uuid, puesto_catalogo uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
  reg registro_pendiente%ROWTYPE;
BEGIN
  SELECT * INTO yo FROM app_contexto() ctx WHERE rol_es_admin(ctx.rol);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RN-07: solo un admin activo puede resolver un alta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_solo_admin';
  END IF;
  IF NOT admin_alcanza_centro(yo.usuario_id, centro) THEN
    RAISE EXCEPTION 'RN-11: el centro no está en el subárbol de quien aprueba'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_centro_en_alcance';
  END IF;
  IF puesto_catalogo IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM puesto p WHERE p.id = puesto_catalogo AND p.empresa_id = yo.empresa_id AND p.activo
  ) THEN
    RAISE EXCEPTION 'C2: el puesto no está en el catálogo de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_puesto_valido';
  END IF;

  SELECT * INTO reg FROM registro_pendiente r WHERE r.id = alta AND r.empresa_id = yo.empresa_id;
  PERFORM invitacion_bloquear_correo(reg.email);
  PERFORM 1 FROM cuenta c WHERE c.id = reg.cuenta_id FOR UPDATE;
  -- Con la cuenta bloqueada: pudo resolverse, sustituirse o descartarse mientras tanto.
  UPDATE registro_pendiente r
     SET estado = 'aprobado', centro_costo_id = centro, puesto_id = puesto_catalogo,
         revisado_por = yo.usuario_id, revisado_en = now()
   WHERE r.id = alta AND r.empresa_id = yo.empresa_id AND r.estado = 'pendiente';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'C2: la solicitud ya no está pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_pendiente';
  END IF;

  INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo, puesto, puesto_id)
  VALUES (reg.cuenta_id, reg.empresa_id, centro, 'empleado', reg.email, reg.nombre_completo, reg.puesto, puesto_catalogo);
  -- A4: entra directo. Solo se completan sesiones que no tenían ningún privilegio (RP-03).
  UPDATE sesion s SET empresa_id = reg.empresa_id, rol = 'empleado', centro_costo_id = centro
   WHERE s.usuario_id = reg.cuenta_id AND s.empresa_id IS NULL;
  -- RN-10: las invitaciones a ese correo ya no tienen sentido.
  DELETE FROM invitacion i WHERE i.email = reg.email AND i.aceptada_en IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION app_alta_rechazar(alta uuid, motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
BEGIN
  SELECT * INTO yo FROM app_contexto() ctx WHERE rol_es_admin(ctx.rol);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RN-07: solo un admin activo puede resolver un alta'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_solo_admin';
  END IF;
  UPDATE registro_pendiente r
     SET estado = 'rechazado', motivo_rechazo = motivo, revisado_por = yo.usuario_id, revisado_en = now()
   WHERE r.id = alta AND r.empresa_id = yo.empresa_id AND r.estado = 'pendiente';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'C2: la solicitud ya no está pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_pendiente';
  END IF;
END;
$$;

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

DROP FUNCTION invitacion_exigir_permiso(text, uuid);
DROP FUNCTION alta_exigir_permiso(uuid);
DROP FUNCTION admin_fijar_perfil();
