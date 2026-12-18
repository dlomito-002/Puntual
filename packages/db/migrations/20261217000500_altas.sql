-- Up Migration
-- Fase 2e: alta con código de empresa (A4, C2, RN-10, RN-11, RN-12).
--
-- * Una cuenta sin perfil solicita el alta; un admin de esa empresa la aprueba,
--   eligiendo un centro de su subárbol, o la rechaza con un motivo.
-- * Cada cuenta tiene como mucho una solicitud pendiente: enviar otra la
--   sustituye. Las rechazadas se conservan.
-- * Lo que pidió quien registró un correo ajeno no pasa a su dueño: al verificar
--   o cambiar el correo de la cuenta se descarta lo que no esté aprobado.
-- * Orden de bloqueo: el correo (invitacion_bloquear_correo), la fila de cuenta
--   y después la solicitud.

CREATE TABLE registro_pendiente (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cuenta_id        uuid NOT NULL REFERENCES cuenta (id) ON DELETE CASCADE,
  empresa_id       uuid NOT NULL REFERENCES empresa (id),
  -- Copia de la cuenta al solicitar. No se desfasa: si cambian, la solicitud se descarta.
  email            citext NOT NULL,
  email_verificado boolean NOT NULL,
  nombre_completo  text NOT NULL CHECK (char_length(btrim(nombre_completo)) BETWEEN 1 AND 160),
  puesto           text NOT NULL CHECK (char_length(btrim(puesto)) BETWEEN 1 AND 120),
  estado           text NOT NULL DEFAULT 'pendiente'
                     CONSTRAINT registro_pendiente_estado_valido CHECK (estado IN ('pendiente', 'aprobado', 'rechazado')),
  centro_costo_id  uuid,
  puesto_id        uuid,
  motivo_rechazo   text
                     CONSTRAINT registro_pendiente_motivo CHECK (char_length(btrim(motivo_rechazo)) BETWEEN 1 AND 500),
  revisado_por     uuid,
  revisado_en      timestamptz,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  actualizado_en   timestamptz NOT NULL DEFAULT now(),
  actualizado_por  uuid,
  UNIQUE (empresa_id, id),
  FOREIGN KEY (empresa_id, centro_costo_id) REFERENCES centro_costo (empresa_id, id),
  FOREIGN KEY (empresa_id, puesto_id) REFERENCES puesto (empresa_id, id),
  FOREIGN KEY (empresa_id, revisado_por) REFERENCES perfil (empresa_id, id),
  CONSTRAINT registro_pendiente_resolucion CHECK (
    (estado = 'pendiente') = (revisado_por IS NULL)
    AND (estado = 'pendiente') = (revisado_en IS NULL)
    AND (estado = 'aprobado') = (centro_costo_id IS NOT NULL)
    AND (estado = 'rechazado') = (motivo_rechazo IS NOT NULL)
    AND (estado = 'aprobado' OR puesto_id IS NULL)
  )
);
CREATE UNIQUE INDEX registro_pendiente_uno_por_cuenta ON registro_pendiente (cuenta_id) WHERE estado = 'pendiente';
CREATE INDEX registro_pendiente_cuenta_idx ON registro_pendiente (cuenta_id, creado_en);
CREATE INDEX registro_pendiente_bandeja_idx ON registro_pendiente (empresa_id, creado_en) WHERE estado = 'pendiente';
CREATE TRIGGER registro_pendiente_00_auditoria BEFORE INSERT OR UPDATE ON registro_pendiente
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();

ALTER TABLE registro_pendiente ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
-- Todo menos quién la revisó: la persona no tiene por qué saberlo.
GRANT SELECT (id, cuenta_id, empresa_id, email, email_verificado, nombre_completo, puesto, estado, centro_costo_id,
  puesto_id, motivo_rechazo, creado_en) ON registro_pendiente TO carrousel_app;
-- La propia (aún no hay perfil, así que no sirve app_contexto) y, para un admin,
-- las pendientes de su empresa: cualquiera puede asignarles un centro suyo.
CREATE POLICY registro_pendiente_leer ON registro_pendiente FOR SELECT TO carrousel_app
  USING (
    cuenta_id = nullif(current_setting('app.usuario_id', true), '')::uuid
    OR (estado = 'pendiente' AND app_es_admin() AND empresa_id = (SELECT empresa_id FROM app_contexto()))
  );

-- ── Solicitudes que dejan de tener sentido ────────────────────────────────
CREATE FUNCTION cuenta_descartar_altas() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM registro_pendiente r WHERE r.cuenta_id = NEW.id AND r.estado <> 'aprobado';
  RETURN NULL;
END;
$$;
CREATE TRIGGER cuenta_30_descartar_altas AFTER UPDATE OF email, email_verificado_en ON cuenta
  FOR EACH ROW WHEN (
    NEW.email IS DISTINCT FROM OLD.email
    OR (OLD.email_verificado_en IS NULL AND NEW.email_verificado_en IS NOT NULL)
  )
  EXECUTE FUNCTION cuenta_descartar_altas();

-- RN-10: con un perfil (p. ej. por invitación) ya no hay alta que aprobar.
CREATE FUNCTION perfil_descartar_altas() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM registro_pendiente r WHERE r.cuenta_id = NEW.id AND r.estado = 'pendiente';
  RETURN NULL;
END;
$$;
CREATE TRIGGER perfil_30_descartar_altas AFTER INSERT ON perfil
  FOR EACH ROW EXECUTE FUNCTION perfil_descartar_altas();

-- ── Solicitar (A4) ─────────────────────────────────────────────────────────
-- Exige que la sesión siga viva con la cuenta ya bloqueada: si entretanto se
-- recuperó la cuenta, quien la ocupaba no deja su solicitud a la persona dueña.
CREATE FUNCTION app_alta_solicitar(codigo_empresa citext, nombre_declarado text, puesto_declarado text, sesion_actual bytea)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo cuenta%ROWTYPE;
  destino uuid;
  nueva uuid;
BEGIN
  SELECT * INTO yo FROM cuenta c
   WHERE c.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM sesion s WHERE s.token_hash = sesion_actual AND s.usuario_id = yo.id AND s.expira_en > now()
  ) THEN
    RAISE EXCEPTION 'A4: la sesión ya no es válida'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_sesion_vigente';
  END IF;
  IF EXISTS (SELECT 1 FROM perfil p WHERE p.id = yo.id) THEN
    RAISE EXCEPTION 'RN-10: la cuenta ya tiene un perfil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_sin_perfil';
  END IF;
  SELECT e.id INTO destino FROM empresa e WHERE e.codigo = codigo_empresa AND e.activa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A4: el código de empresa no es válido'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'alta_codigo_empresa';
  END IF;

  DELETE FROM registro_pendiente r WHERE r.cuenta_id = yo.id AND r.estado = 'pendiente';
  INSERT INTO registro_pendiente (cuenta_id, empresa_id, email, email_verificado, nombre_completo, puesto)
  VALUES (yo.id, destino, yo.email, yo.email_verificado_en IS NOT NULL, nombre_declarado, puesto_declarado)
  RETURNING id INTO nueva;
  RETURN nueva;
END;
$$;

-- ── Aprobar y rechazar (C2) ───────────────────────────────────────────────
-- Una solicitud inexistente, resuelta o de otra empresa da el mismo error.
CREATE FUNCTION app_alta_aprobar(alta uuid, centro uuid, puesto_catalogo uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
  reg registro_pendiente%ROWTYPE;
BEGIN
  SELECT * INTO yo FROM app_contexto() ctx WHERE ctx.rol = 'admin';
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

CREATE FUNCTION app_alta_rechazar(alta uuid, motivo text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo record;
BEGIN
  SELECT * INTO yo FROM app_contexto() ctx WHERE ctx.rol = 'admin';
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

REVOKE ALL ON FUNCTION cuenta_descartar_altas(), perfil_descartar_altas(),
  app_alta_solicitar(citext, text, text, bytea), app_alta_aprobar(uuid, uuid, uuid), app_alta_rechazar(uuid, text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_alta_solicitar(citext, text, text, bytea), app_alta_aprobar(uuid, uuid, uuid),
  app_alta_rechazar(uuid, text) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_alta_rechazar(uuid, text);
DROP FUNCTION app_alta_aprobar(uuid, uuid, uuid);
DROP FUNCTION app_alta_solicitar(citext, text, text, bytea);
DROP TRIGGER perfil_30_descartar_altas ON perfil;
DROP FUNCTION perfil_descartar_altas();
DROP TRIGGER cuenta_30_descartar_altas ON cuenta;
DROP FUNCTION cuenta_descartar_altas();
DROP TABLE registro_pendiente;
