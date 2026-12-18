-- Up Migration
-- Fase 1d: reglas de jerarquía y de parques (docs/05-reglas-de-negocio.md).
--
-- Los triggers que reparan datos (RN-05, RN-06) son SECURITY DEFINER: la
-- reparación no puede depender de los permisos de quien provocó el cambio,
-- porque la regla exige que ese cambio nunca se bloquee por ella.
--
-- RN-21: la marca que habilita la sincronización del principal es
-- pg_trigger_depth() > 1, es decir, que la escritura venga de otro trigger.
-- El cliente no puede fijarla ni adivinarla.

-- ── RN-05: el jefe de un centro es un admin activo de la misma empresa ────
-- La misma empresa ya la garantiza la clave foránea compuesta (RN-01).
-- SECURITY DEFINER: quien designa puede no ver (por RLS) al perfil del jefe.
CREATE FUNCTION centro_costo_validar_jefe() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

REVOKE EXECUTE ON FUNCTION centro_costo_validar_jefe() FROM PUBLIC;

CREATE TRIGGER centro_costo_15_jefe
  BEFORE INSERT OR UPDATE OF jefe_id ON centro_costo
  FOR EACH ROW EXECUTE FUNCTION centro_costo_validar_jefe();

-- BEFORE (no AFTER): al cambiar de empresa, la clave foránea del jefe se
-- comprueba antes que cualquier trigger AFTER propio; hay que soltarlo antes.
CREATE FUNCTION perfil_quitar_jefaturas() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE centro_costo SET jefe_id = NULL WHERE jefe_id = OLD.id;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION perfil_quitar_jefaturas() FROM PUBLIC;

CREATE TRIGGER perfil_10_quitar_jefaturas
  BEFORE UPDATE OF rol, activo, empresa_id ON perfil
  FOR EACH ROW
  WHEN (NEW.rol <> 'admin' OR NOT NEW.activo OR NEW.empresa_id <> OLD.empresa_id)
  EXECUTE FUNCTION perfil_quitar_jefaturas();

-- ── RN-04: autorizador de una persona ──────────────────────────────────────
-- El jefe de su centro o el del ancestro más cercano que lo tenga. Una persona
-- no es su propia autorizadora (RN-28): si es jefa de su centro, se sube.
-- Solo para procesos del sistema: la app no la ejecuta directamente.
CREATE FUNCTION autorizador_de(persona uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT anc.jefe_id
    FROM perfil p
    JOIN centro_costo propio ON propio.id = p.centro_costo_id
    JOIN centro_costo anc    ON anc.empresa_id = p.empresa_id AND anc.ruta @> propio.ruta
   WHERE p.id = persona
     AND anc.jefe_id IS NOT NULL
     AND anc.jefe_id <> p.id
   ORDER BY nlevel(anc.ruta) DESC
   LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION autorizador_de(uuid) FROM PUBLIC;

-- ── RN-06: exactamente un CECO principal por parque, activo ────────────────
-- Datos previos: alinea las filas existentes con parque.centro_costo_id.
UPDATE parque_centro pc
   SET principal = false
  FROM parque p
 WHERE p.id = pc.parque_id AND pc.principal AND pc.centro_costo_id <> p.centro_costo_id;
INSERT INTO parque_centro (empresa_id, parque_id, centro_costo_id, principal, activo)
SELECT empresa_id, id, centro_costo_id, true, true FROM parque
ON CONFLICT (parque_id, centro_costo_id) DO UPDATE SET principal = true, activo = true;

ALTER TABLE parque_centro
  ADD CONSTRAINT parque_centro_principal_activo CHECK (activo OR NOT principal);
CREATE UNIQUE INDEX parque_centro_un_principal ON parque_centro (parque_id) WHERE principal;

-- Sincroniza parque_centro con parque.centro_costo_id. El principal anterior
-- se conserva como histórico: se desactiva, no se borra.
CREATE FUNCTION parque_sincronizar_principal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    UPDATE parque_centro
       SET principal = false, activo = false
     WHERE parque_id = NEW.id AND principal;
  END IF;

  INSERT INTO parque_centro (empresa_id, parque_id, centro_costo_id, principal, activo)
  VALUES (NEW.empresa_id, NEW.id, NEW.centro_costo_id, true, true)
  ON CONFLICT (parque_id, centro_costo_id) DO UPDATE SET principal = true, activo = true;

  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION parque_sincronizar_principal() FROM PUBLIC;

CREATE TRIGGER parque_10_sincronizar_principal
  AFTER INSERT OR UPDATE OF centro_costo_id ON parque
  FOR EACH ROW
  EXECUTE FUNCTION parque_sincronizar_principal();

-- RN-21: fuera de la sincronización nadie crea, quita, mueve ni borra el principal.
-- Desactivarlo lo impide parque_centro_principal_activo.
CREATE FUNCTION parque_centro_proteger_principal() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF (TG_OP = 'INSERT' AND NEW.principal)
     OR (TG_OP = 'DELETE' AND OLD.principal)
     OR (TG_OP = 'UPDATE' AND (OLD.principal OR NEW.principal)
         AND (NEW.principal IS DISTINCT FROM OLD.principal
              OR NEW.centro_costo_id <> OLD.centro_costo_id
              OR NEW.parque_id <> OLD.parque_id)) THEN
    RAISE EXCEPTION 'RN-06: el centro principal de un parque se cambia desde el parque'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'parque_centro_principal_sistema';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER parque_centro_10_proteger_principal
  BEFORE INSERT OR UPDATE OR DELETE ON parque_centro
  FOR EACH ROW EXECUTE FUNCTION parque_centro_proteger_principal();

-- Down Migration
DROP TRIGGER parque_centro_10_proteger_principal ON parque_centro;
DROP FUNCTION parque_centro_proteger_principal();
DROP TRIGGER parque_10_sincronizar_principal ON parque;
DROP FUNCTION parque_sincronizar_principal();
DROP INDEX parque_centro_un_principal;
ALTER TABLE parque_centro DROP CONSTRAINT parque_centro_principal_activo;
DROP FUNCTION autorizador_de(uuid);
DROP TRIGGER perfil_10_quitar_jefaturas ON perfil;
DROP FUNCTION perfil_quitar_jefaturas();
DROP TRIGGER centro_costo_15_jefe ON centro_costo;
DROP FUNCTION centro_costo_validar_jefe();
