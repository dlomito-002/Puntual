-- Up Migration
-- Fase 4c: la jornada que respalda una solicitud es del mismo lugar (RN-25).
-- Las solicitudes ya guardadas no cambian: solo se valida lo que se escribe.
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

-- Down Migration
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
     AND (nueva OR (NEW.jornada_id, NEW.empleado_id, NEW.inicio, NEW.fin)
                   IS DISTINCT FROM (OLD.jornada_id, OLD.empleado_id, OLD.inicio, OLD.fin)) THEN
    PERFORM 1 FROM jornada j
      WHERE j.id = NEW.jornada_id AND j.empleado_id = NEW.empleado_id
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
