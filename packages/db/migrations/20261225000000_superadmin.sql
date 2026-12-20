-- Up Migration
-- Fase 5e: super admin de cada empresa (doc 03).
--
-- * Gestiona a todas las personas, centros y parques de SU empresa, sea cual sea su centro.
--   Un admin sigue limitado a su subárbol. Nadie sale de su empresa (RNF-02).
-- * En lo demás es un admin: puede ser jefe (RN-05) y revisar (RN-28), nunca lo propio.

-- Toda regla «es un admin» pasa por aquí: el super admin también lo es.
CREATE FUNCTION rol_es_admin(rol text) RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$ SELECT rol IN ('admin', 'superadmin') $$;

-- La rama que gestiona. La ruta vacía contiene a todas las demás, también las de otras
-- empresas: quien la compare filtra además por empresa.
CREATE FUNCTION rol_alcance(rol text, ruta ltree) RETURNS ltree
LANGUAGE sql IMMUTABLE
AS $$ SELECT CASE WHEN rol = 'superadmin' THEN ''::ltree ELSE ruta END $$;

ALTER TABLE perfil
  DROP CONSTRAINT perfil_rol_valido,
  ADD CONSTRAINT perfil_rol_valido CHECK (rol IN ('empleado', 'admin', 'superadmin'));
ALTER TABLE sesion
  DROP CONSTRAINT sesion_rol_check,
  ADD CONSTRAINT sesion_rol_check CHECK (rol IN ('empleado', 'admin', 'superadmin'));
ALTER TABLE invitacion
  DROP CONSTRAINT invitacion_rol_valido,
  ADD CONSTRAINT invitacion_rol_valido CHECK (rol IN ('empleado', 'admin', 'superadmin'));

-- ── Alcance ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_contexto() RETURNS TABLE(usuario_id uuid, empresa_id uuid, centro_costo_id uuid, rol text, ruta ltree)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, p.empresa_id, p.centro_costo_id, p.rol, rol_alcance(p.rol, c.ruta)
    FROM perfil p
    JOIN empresa e      ON e.id = p.empresa_id AND e.activa
    JOIN centro_costo c ON c.id = p.centro_costo_id
   WHERE p.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     AND p.activo
$$;

CREATE OR REPLACE FUNCTION app_es_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM app_contexto() WHERE rol_es_admin(rol))
$$;

CREATE OR REPLACE FUNCTION app_personas_en_alcance() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id
    FROM app_contexto() ctx
    JOIN perfil p       ON p.empresa_id = ctx.empresa_id
    JOIN centro_costo c ON c.id = p.centro_costo_id
   WHERE p.id = ctx.usuario_id OR (rol_es_admin(ctx.rol) AND c.ruta <@ ctx.ruta)
$$;

CREATE OR REPLACE FUNCTION app_parque_en_alcance(parque uuid) RETURNS boolean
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
        OR (rol_es_admin(ctx.rol) AND app_centro_en_subarbol(p.centro_costo_id))
  )
$$;

CREATE OR REPLACE FUNCTION admin_alcanza_centro(admin uuid, centro uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM perfil p
      JOIN empresa e         ON e.id = p.empresa_id AND e.activa
      JOIN centro_costo suyo ON suyo.id = p.centro_costo_id
      JOIN centro_costo c    ON c.id = centro AND c.empresa_id = p.empresa_id AND c.ruta <@ rol_alcance(p.rol, suyo.ruta)
     WHERE p.id = admin AND p.activo AND rol_es_admin(p.rol)
  )
$$;

-- ── RP-05: a quién se avisa ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_lectores_de_persona(persona uuid) RETURNS SETOF uuid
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
     AND (lector.id = p.id OR (rol_es_admin(lector.rol) AND c.ruta <@ rol_alcance(lector.rol, suyo.ruta)))
$$;

CREATE OR REPLACE FUNCTION app_lectores_de_alta(cuenta uuid, empresa_destino uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT cuenta
  UNION
  SELECT p.id
    FROM perfil p JOIN empresa e ON e.id = p.empresa_id AND e.activa
   WHERE p.empresa_id = empresa_destino AND rol_es_admin(p.rol) AND p.activo
$$;

-- ── Reglas que exigen un admin ─────────────────────────────────────────────
DROP TRIGGER perfil_10_quitar_jefaturas ON perfil;
CREATE TRIGGER perfil_10_quitar_jefaturas
  BEFORE UPDATE OF rol, activo, empresa_id ON perfil
  FOR EACH ROW
  WHEN (NEW.rol NOT IN ('admin', 'superadmin') OR NOT NEW.activo OR NEW.empresa_id <> OLD.empresa_id)
  EXECUTE FUNCTION perfil_quitar_jefaturas();

CREATE OR REPLACE FUNCTION centro_costo_validar_jefe() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.jefe_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM perfil
     WHERE id = NEW.jefe_id AND rol_es_admin(rol) AND activo
  ) THEN
    RAISE EXCEPTION 'RN-05: el jefe de un centro debe ser un admin activo de la misma empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'centro_costo_jefe_admin_activo';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION solicitud_validar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  nueva boolean := TG_OP = 'INSERT';
BEGIN
  IF nueva AND NEW.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'RN-22: una solicitud nace pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_nace_pendiente';
  END IF;

  -- Salvo a quién pertenece: reasignarla vuelve a validar al revisor (RN-29).
  IF NOT nueva AND OLD.estado <> 'pendiente'
     AND (NEW.estado, NEW.revisado_por, NEW.revisado_en, NEW.comentario_admin,
          NEW.inicio, NEW.fin, NEW.justificacion, NEW.parque_id, NEW.centro_costo_id, NEW.jornada_id)
         IS DISTINCT FROM
         (OLD.estado, OLD.revisado_por, OLD.revisado_en, OLD.comentario_admin,
          OLD.inicio, OLD.fin, OLD.justificacion, OLD.parque_id, OLD.centro_costo_id, OLD.jornada_id) THEN
    RAISE EXCEPTION 'RN-27: una solicitud aprobada, rechazada o cancelada ya no cambia'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_estado_final';
  END IF;

  IF nueva OR (NEW.empresa_id, NEW.parque_id, NEW.centro_costo_id)
              IS DISTINCT FROM (OLD.empresa_id, OLD.parque_id, OLD.centro_costo_id) THEN
    PERFORM 1 FROM parque_centro pc
      WHERE pc.empresa_id = NEW.empresa_id AND pc.parque_id = NEW.parque_id
        AND pc.centro_costo_id = NEW.centro_costo_id AND pc.activo
        FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RN-23: el centro de costo no está habilitado para ese lugar'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_centro_habilitado';
    END IF;
  END IF;

  IF NEW.jornada_id IS NOT NULL
     AND (nueva OR (NEW.jornada_id, NEW.empleado_id, NEW.parque_id, NEW.inicio, NEW.fin)
                   IS DISTINCT FROM (OLD.jornada_id, OLD.empleado_id, OLD.parque_id, OLD.inicio, OLD.fin)) THEN
    PERFORM 1 FROM jornada j
      WHERE j.id = NEW.jornada_id AND j.empleado_id = NEW.empleado_id AND j.parque_id = NEW.parque_id
        AND j.salida_en IS NOT NULL AND j.salida_dentro_geocerca
        -- La app recibe las horas en milisegundos: la de entrada, tal cual, debe valer.
        AND NEW.inicio >= date_trunc('milliseconds', j.entrada_en) AND NEW.fin <= j.salida_en
        FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RN-25: la jornada no puede respaldar esta solicitud'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_jornada_valida';
    END IF;
  END IF;

  -- Solo al firmar o al reasignar (RN-29): la baja posterior del revisor no toca lo que firmó.
  IF NEW.revisado_por IS NOT NULL
     AND (nueva OR (NEW.revisado_por, NEW.empleado_id, NEW.empresa_id)
                   IS DISTINCT FROM (OLD.revisado_por, OLD.empleado_id, OLD.empresa_id)) THEN
    PERFORM 1 FROM perfil p
      WHERE p.id = NEW.revisado_por AND p.empresa_id = NEW.empresa_id
        AND rol_es_admin(p.rol) AND p.activo AND p.id <> NEW.empleado_id
        FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RN-28: revisa un admin activo de la misma empresa, distinto de quien solicita'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_revisor_valido';
    END IF;
  END IF;
  RETURN NEW;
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

REVOKE ALL ON FUNCTION rol_es_admin(text), rol_alcance(text, ltree) FROM PUBLIC;

-- Quien administraba la raíz ya gestionaba toda su empresa: así ninguna se queda sin quien
-- la configure. Tendrá que volver a iniciar sesión (RP-03).
UPDATE perfil p SET rol = 'superadmin'
  FROM centro_costo c
 WHERE c.id = p.centro_costo_id AND c.padre_id IS NULL AND p.rol = 'admin' AND p.activo;

-- Down Migration
UPDATE perfil SET rol = 'admin' WHERE rol = 'superadmin';
-- Las pendientes se anulan: nadie quiso invitar a un admin.
DELETE FROM invitacion WHERE rol = 'superadmin' AND aceptada_en IS NULL;
UPDATE invitacion SET rol = 'admin' WHERE rol = 'superadmin';
DELETE FROM sesion WHERE rol = 'superadmin';

DROP TRIGGER perfil_10_quitar_jefaturas ON perfil;
CREATE TRIGGER perfil_10_quitar_jefaturas
  BEFORE UPDATE OF rol, activo, empresa_id ON perfil
  FOR EACH ROW
  WHEN (NEW.rol <> 'admin' OR NOT NEW.activo OR NEW.empresa_id <> OLD.empresa_id)
  EXECUTE FUNCTION perfil_quitar_jefaturas();

CREATE OR REPLACE FUNCTION app_contexto() RETURNS TABLE(usuario_id uuid, empresa_id uuid, centro_costo_id uuid, rol text, ruta ltree)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, p.empresa_id, p.centro_costo_id, p.rol, c.ruta
    FROM perfil p
    JOIN empresa e      ON e.id = p.empresa_id AND e.activa
    JOIN centro_costo c ON c.id = p.centro_costo_id
   WHERE p.id = nullif(current_setting('app.usuario_id', true), '')::uuid
     AND p.activo
$$;

CREATE OR REPLACE FUNCTION app_es_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM app_contexto() WHERE rol = 'admin')
$$;

CREATE OR REPLACE FUNCTION app_personas_en_alcance() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id
    FROM app_contexto() ctx
    JOIN perfil p       ON p.empresa_id = ctx.empresa_id
    JOIN centro_costo c ON c.id = p.centro_costo_id
   WHERE p.id = ctx.usuario_id OR (ctx.rol = 'admin' AND c.ruta <@ ctx.ruta)
$$;

CREATE OR REPLACE FUNCTION app_parque_en_alcance(parque uuid) RETURNS boolean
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

CREATE OR REPLACE FUNCTION admin_alcanza_centro(admin uuid, centro uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM perfil p
      JOIN empresa e         ON e.id = p.empresa_id AND e.activa
      JOIN centro_costo suyo ON suyo.id = p.centro_costo_id
      JOIN centro_costo c    ON c.id = centro AND c.empresa_id = p.empresa_id AND c.ruta <@ suyo.ruta
     WHERE p.id = admin AND p.activo AND p.rol = 'admin'
  )
$$;

CREATE OR REPLACE FUNCTION app_lectores_de_persona(persona uuid) RETURNS SETOF uuid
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

CREATE OR REPLACE FUNCTION app_lectores_de_alta(cuenta uuid, empresa_destino uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT cuenta
  UNION
  SELECT p.id
    FROM perfil p JOIN empresa e ON e.id = p.empresa_id AND e.activa
   WHERE p.empresa_id = empresa_destino AND p.rol = 'admin' AND p.activo
$$;

CREATE OR REPLACE FUNCTION centro_costo_validar_jefe() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.jefe_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM perfil
     WHERE id = NEW.jefe_id AND rol = 'admin' AND activo
  ) THEN
    RAISE EXCEPTION 'RN-05: el jefe de un centro debe ser un admin activo de la misma empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'centro_costo_jefe_admin_activo';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION solicitud_validar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  nueva boolean := TG_OP = 'INSERT';
BEGIN
  IF nueva AND NEW.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'RN-22: una solicitud nace pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_nace_pendiente';
  END IF;

  -- Salvo a quién pertenece: reasignarla vuelve a validar al revisor (RN-29).
  IF NOT nueva AND OLD.estado <> 'pendiente'
     AND (NEW.estado, NEW.revisado_por, NEW.revisado_en, NEW.comentario_admin,
          NEW.inicio, NEW.fin, NEW.justificacion, NEW.parque_id, NEW.centro_costo_id, NEW.jornada_id)
         IS DISTINCT FROM
         (OLD.estado, OLD.revisado_por, OLD.revisado_en, OLD.comentario_admin,
          OLD.inicio, OLD.fin, OLD.justificacion, OLD.parque_id, OLD.centro_costo_id, OLD.jornada_id) THEN
    RAISE EXCEPTION 'RN-27: una solicitud aprobada, rechazada o cancelada ya no cambia'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_estado_final';
  END IF;

  IF nueva OR (NEW.empresa_id, NEW.parque_id, NEW.centro_costo_id)
              IS DISTINCT FROM (OLD.empresa_id, OLD.parque_id, OLD.centro_costo_id) THEN
    PERFORM 1 FROM parque_centro pc
      WHERE pc.empresa_id = NEW.empresa_id AND pc.parque_id = NEW.parque_id
        AND pc.centro_costo_id = NEW.centro_costo_id AND pc.activo
        FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RN-23: el centro de costo no está habilitado para ese lugar'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_centro_habilitado';
    END IF;
  END IF;

  IF NEW.jornada_id IS NOT NULL
     AND (nueva OR (NEW.jornada_id, NEW.empleado_id, NEW.parque_id, NEW.inicio, NEW.fin)
                   IS DISTINCT FROM (OLD.jornada_id, OLD.empleado_id, OLD.parque_id, OLD.inicio, OLD.fin)) THEN
    PERFORM 1 FROM jornada j
      WHERE j.id = NEW.jornada_id AND j.empleado_id = NEW.empleado_id AND j.parque_id = NEW.parque_id
        AND j.salida_en IS NOT NULL AND j.salida_dentro_geocerca
        -- La app recibe las horas en milisegundos: la de entrada, tal cual, debe valer.
        AND NEW.inicio >= date_trunc('milliseconds', j.entrada_en) AND NEW.fin <= j.salida_en
        FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RN-25: la jornada no puede respaldar esta solicitud'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_jornada_valida';
    END IF;
  END IF;

  -- Solo al firmar o al reasignar (RN-29): la baja posterior del revisor no toca lo que firmó.
  IF NEW.revisado_por IS NOT NULL
     AND (nueva OR (NEW.revisado_por, NEW.empleado_id, NEW.empresa_id)
                   IS DISTINCT FROM (OLD.revisado_por, OLD.empleado_id, OLD.empresa_id)) THEN
    PERFORM 1 FROM perfil p
      WHERE p.id = NEW.revisado_por AND p.empresa_id = NEW.empresa_id
        AND p.rol = 'admin' AND p.activo AND p.id <> NEW.empleado_id
        FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RN-28: revisa un admin activo de la misma empresa, distinto de quien solicita'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_revisor_valido';
    END IF;
  END IF;
  RETURN NEW;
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

CREATE OR REPLACE FUNCTION app_alta_rechazar(alta uuid, motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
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

DROP FUNCTION rol_alcance(text, ltree);
DROP FUNCTION rol_es_admin(text);

ALTER TABLE invitacion
  DROP CONSTRAINT invitacion_rol_valido,
  ADD CONSTRAINT invitacion_rol_valido CHECK (rol IN ('empleado', 'admin'));
ALTER TABLE sesion
  DROP CONSTRAINT sesion_rol_check,
  ADD CONSTRAINT sesion_rol_check CHECK (rol IN ('empleado', 'admin'));
ALTER TABLE perfil
  DROP CONSTRAINT perfil_rol_valido,
  ADD CONSTRAINT perfil_rol_valido CHECK (rol IN ('empleado', 'admin'));
