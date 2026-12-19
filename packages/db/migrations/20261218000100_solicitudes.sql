-- Up Migration
-- Fase 4a: solicitudes de horas extras y su revisión (B3, B5, C1, RN-22 a RN-30).
--
-- * Las invariantes (RN-22 a RN-29) van en restricciones y en un trigger: valen
--   aunque escriba un proceso del sistema (RP-06). Quién puede pedir, cancelar o
--   revisar lo deciden las funciones app_*, el único camino de la app.
-- * Orden de bloqueo: la fila de perfil de quien actúa (igual que al marcar) y
--   después la solicitud, el centro habilitado y la jornada.

-- RN-01 y RN-06: la solicitud apunta al centro habilitado en ese lugar, que deja de poder borrarse.
ALTER TABLE parque_centro ADD CONSTRAINT parque_centro_empresa_unico UNIQUE (empresa_id, parque_id, centro_costo_id);

CREATE TABLE solicitud_horas_extras (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid NOT NULL REFERENCES empresa (id),
  empleado_id      uuid NOT NULL,
  parque_id        uuid NOT NULL,
  centro_costo_id  uuid NOT NULL,
  jornada_id       uuid,
  inicio           timestamptz NOT NULL,
  fin              timestamptz NOT NULL,
  justificacion    text NOT NULL
                     CONSTRAINT solicitud_justificacion
                     CHECK (char_length(btrim(justificacion, E' \t\n\r')) BETWEEN 10 AND 2000),
  estado           text NOT NULL DEFAULT 'pendiente'
                     CONSTRAINT solicitud_estado_valido
                     CHECK (estado IN ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  comentario_admin text,
  revisado_por     uuid,
  revisado_en      timestamptz,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  actualizado_en   timestamptz NOT NULL DEFAULT now(),
  actualizado_por  uuid,
  UNIQUE (empresa_id, id),
  FOREIGN KEY (empresa_id, empleado_id) REFERENCES perfil (empresa_id, id),
  FOREIGN KEY (empresa_id, parque_id) REFERENCES parque (empresa_id, id),
  FOREIGN KEY (empresa_id, parque_id, centro_costo_id)
    REFERENCES parque_centro (empresa_id, parque_id, centro_costo_id),
  FOREIGN KEY (empresa_id, jornada_id) REFERENCES jornada (empresa_id, id),
  FOREIGN KEY (empresa_id, revisado_por) REFERENCES perfil (empresa_id, id),
  CONSTRAINT solicitud_rango CHECK (fin > inicio AND fin - inicio <= interval '24 hours'),
  -- RN-28: firma y fecha, si y solo si está aprobada o rechazada.
  CONSTRAINT solicitud_firma CHECK (
    (estado IN ('aprobada', 'rechazada')) = (revisado_por IS NOT NULL)
    AND (estado IN ('aprobada', 'rechazada')) = (revisado_en IS NOT NULL)
  ),
  CONSTRAINT solicitud_comentario CHECK (
    comentario_admin IS NULL
    OR (estado IN ('aprobada', 'rechazada') AND char_length(comentario_admin) <= 2000)
  ),
  -- RN-24: las rechazadas y las canceladas no cuentan. Una puede empezar justo cuando acaba otra.
  CONSTRAINT solicitud_sin_solapes EXCLUDE USING gist (empleado_id WITH =, tstzrange(inicio, fin) WITH &&)
    WHERE (estado IN ('pendiente', 'aprobada'))
);
-- RN-26.
CREATE UNIQUE INDEX solicitud_una_por_jornada ON solicitud_horas_extras (jornada_id)
  WHERE estado IN ('pendiente', 'aprobada');
CREATE INDEX solicitud_empleado_idx ON solicitud_horas_extras (empleado_id, creado_en DESC);
CREATE INDEX solicitud_bandeja_idx ON solicitud_horas_extras (empresa_id, creado_en) WHERE estado = 'pendiente';
CREATE INDEX solicitud_revisor_idx ON solicitud_horas_extras (revisado_por);
CREATE TRIGGER solicitud_00_auditoria BEFORE INSERT OR UPDATE ON solicitud_horas_extras
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();

-- ── Invariantes, escriba quien escriba ────────────────────────────────────
-- Cada FOR SHARE espera a quien esté cambiando esa fila y comprueba el resultado.
CREATE FUNCTION solicitud_validar() RETURNS trigger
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
CREATE TRIGGER solicitud_10_validar BEFORE INSERT OR UPDATE ON solicitud_horas_extras
  FOR EACH ROW EXECUTE FUNCTION solicitud_validar();

-- RNF-09: ni siquiera el sistema borra solicitudes.
CREATE FUNCTION solicitud_impedir_borrado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RNF-09: una solicitud no se borra'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_no_se_borra';
END;
$$;
CREATE TRIGGER solicitud_20_impedir_borrado BEFORE DELETE ON solicitud_horas_extras
  FOR EACH ROW EXECUTE FUNCTION solicitud_impedir_borrado();

-- ── Lectura ────────────────────────────────────────────────────────────────
ALTER TABLE solicitud_horas_extras ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
GRANT SELECT ON solicitud_horas_extras TO carrousel_app;
CREATE POLICY solicitud_leer ON solicitud_horas_extras FOR SELECT TO carrousel_app
  USING (empleado_id IN (SELECT app_personas_en_alcance()));

-- Nombres del lugar y del centro de las solicitudes visibles. Pueden haber
-- salido del alcance (traslado, centro retirado) y entonces sus políticas los
-- ocultan. Recibe todas a la vez para calcular el alcance una sola vez.
CREATE FUNCTION app_solicitudes_lugar(ids uuid[])
RETURNS TABLE (solicitud_id uuid, parque text, centro_codigo text, centro text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id, p.nombre::text, c.codigo::text, c.nombre::text
    FROM solicitud_horas_extras s
    JOIN parque p       ON p.id = s.parque_id
    JOIN centro_costo c ON c.id = s.centro_costo_id
   WHERE s.id = ANY (ids) AND s.empleado_id IN (SELECT app_personas_en_alcance())
$$;

-- ── Solicitar (B3) ─────────────────────────────────────────────────────────
CREATE FUNCTION app_solicitud_crear(parque_elegido uuid, centro uuid, desde timestamptz, hasta timestamptz,
                                    motivo text, jornada_respaldo uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := jornada_bloquear_persona();
  nueva uuid;
BEGIN
  -- Un lugar de su alcance, o el de su jornada: pudieron trasladarla después de trabajar allí.
  IF NOT app_parque_en_alcance(parque_elegido) AND NOT EXISTS (
    SELECT 1 FROM jornada j
     WHERE j.id = jornada_respaldo AND j.empleado_id = yo AND j.parque_id = parque_elegido
  ) THEN
    RAISE EXCEPTION 'RP-01: el lugar no está en el alcance de quien solicita'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_parque_en_alcance';
  END IF;

  INSERT INTO solicitud_horas_extras (empresa_id, empleado_id, parque_id, centro_costo_id, jornada_id, inicio, fin, justificacion)
  SELECT ctx.empresa_id, yo, parque_elegido, centro, jornada_respaldo, desde, hasta, motivo FROM app_contexto() ctx
  RETURNING id INTO nueva;
  RETURN nueva;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'RN-24: ya hay una solicitud viva en esas horas'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_sin_solapes';
  WHEN unique_violation THEN
    RAISE EXCEPTION 'RN-26: la jornada ya respalda otra solicitud viva'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_una_por_jornada';
END;
$$;

-- ── Cancelar (B5) ──────────────────────────────────────────────────────────
CREATE FUNCTION app_solicitud_cancelar(solicitud uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := jornada_bloquear_persona();
  estado_actual text;
BEGIN
  SELECT s.estado INTO estado_actual FROM solicitud_horas_extras s
   WHERE s.id = solicitud AND s.empleado_id = yo
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'B5: la solicitud no existe'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_existe';
  END IF;
  IF estado_actual <> 'pendiente' THEN
    RAISE EXCEPTION 'RN-27: la solicitud ya no está pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_pendiente';
  END IF;
  UPDATE solicitud_horas_extras s SET estado = 'cancelada' WHERE s.id = solicitud;
END;
$$;

-- ── Revisar (C1) ───────────────────────────────────────────────────────────
-- Fuera del alcance da el mismo error que si no existiera.
CREATE FUNCTION app_solicitud_revisar(solicitud uuid, decision text, comentario text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := jornada_bloquear_persona();
  reg solicitud_horas_extras%ROWTYPE;
BEGIN
  IF NOT app_es_admin() THEN
    RAISE EXCEPTION 'RN-30: solo un admin revisa solicitudes'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_solo_admin';
  END IF;
  SELECT * INTO reg FROM solicitud_horas_extras s
   WHERE s.id = solicitud AND s.empleado_id IN (SELECT app_personas_en_alcance())
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'C1: la solicitud no existe'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_existe';
  END IF;
  IF reg.empleado_id = yo THEN
    RAISE EXCEPTION 'RN-28: nadie revisa su propia solicitud'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_no_propia';
  END IF;
  IF reg.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'RN-27: la solicitud ya no está pendiente'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'solicitud_pendiente';
  END IF;
  UPDATE solicitud_horas_extras s
     SET estado = decision, comentario_admin = comentario, revisado_por = yo, revisado_en = clock_timestamp()
   WHERE s.id = solicitud;
END;
$$;

REVOKE ALL ON FUNCTION solicitud_validar(), solicitud_impedir_borrado(), app_solicitudes_lugar(uuid[]),
  app_solicitud_crear(uuid, uuid, timestamptz, timestamptz, text, uuid), app_solicitud_cancelar(uuid),
  app_solicitud_revisar(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_solicitudes_lugar(uuid[]),
  app_solicitud_crear(uuid, uuid, timestamptz, timestamptz, text, uuid), app_solicitud_cancelar(uuid),
  app_solicitud_revisar(uuid, text, text) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_solicitud_revisar(uuid, text, text);
DROP FUNCTION app_solicitud_cancelar(uuid);
DROP FUNCTION app_solicitud_crear(uuid, uuid, timestamptz, timestamptz, text, uuid);
DROP FUNCTION app_solicitudes_lugar(uuid[]);
DROP TABLE solicitud_horas_extras;
DROP FUNCTION solicitud_impedir_borrado();
DROP FUNCTION solicitud_validar();
ALTER TABLE parque_centro DROP CONSTRAINT parque_centro_empresa_unico;
