-- Up Migration
-- Fase 6c: el super admin cambia el rol, el centro y el acceso de las personas de su empresa (C9).
--
-- * Nadie se cambia a sí mismo (RN-07). Por eso una empresa no puede quedarse sin super admin:
--   quien hace el cambio sigue siéndolo.
-- * Dar de baja no borra nada (RN-09). Reactivar es siempre una decisión explícita (RN-08).

CREATE FUNCTION persona_exigir_cambio(persona uuid) RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT app_es_superadmin() THEN
    RAISE EXCEPTION 'RN-07: solo un super admin cambia el rol, el centro o el acceso de una persona'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'persona_solo_superadmin';
  END IF;
  IF persona IS NULL OR persona NOT IN (SELECT app_personas_en_alcance()) THEN
    RAISE EXCEPTION 'RP-01: la persona no es de la empresa de quien la cambia'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'persona_en_alcance';
  END IF;
  IF persona = nullif(current_setting('app.usuario_id', true), '')::uuid THEN
    RAISE EXCEPTION 'RN-07: nadie cambia su propio rol, centro o acceso'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'persona_propia';
  END IF;
END;
$$;

-- NULL: ese valor se queda como está. Así dos super admins no se pisan lo que no tocaron.
CREATE FUNCTION app_persona_cambiar(persona uuid, rol_nuevo text, centro_nuevo uuid, activo_nuevo boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  yo uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
BEGIN
  -- Antes de bloquear, para que quien no puede no haga esperar a nadie; y
  -- después, porque pudo dejar de ser super admin durante la espera.
  PERFORM persona_exigir_cambio(persona);
  IF activo_nuevo THEN
    -- Al reactivar se borran sus sesiones: la cuenta se bloquea siempre antes que lo demás.
    PERFORM 1 FROM cuenta c WHERE c.id = persona FOR UPDATE;
  END IF;
  -- En orden, para que dos super admins que se cambien mutuamente no se bloqueen.
  PERFORM 1 FROM perfil p WHERE p.id IN (persona, yo) ORDER BY p.id FOR NO KEY UPDATE;
  PERFORM persona_exigir_cambio(persona);

  IF centro_nuevo IS NOT NULL AND NOT admin_alcanza_centro(yo, centro_nuevo) THEN
    RAISE EXCEPTION 'RN-01: el centro no es de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'persona_centro_en_alcance';
  END IF;

  UPDATE perfil p
     SET rol = COALESCE(rol_nuevo, p.rol),
         centro_costo_id = COALESCE(centro_nuevo, p.centro_costo_id),
         activo = COALESCE(activo_nuevo, p.activo)
   WHERE p.id = persona
     AND (COALESCE(rol_nuevo, p.rol), COALESCE(centro_nuevo, p.centro_costo_id), COALESCE(activo_nuevo, p.activo))
         IS DISTINCT FROM (p.rol, p.centro_costo_id, p.activo);
END;
$$;

-- RN-08: las sesiones de antes de la baja no vuelven a valer solas, la reactive quien la
-- reactive: el teléfono pudo perderse.
CREATE FUNCTION perfil_cerrar_sesiones() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM sesion s WHERE s.usuario_id = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER perfil_20_cerrar_sesiones AFTER UPDATE OF activo ON perfil
  FOR EACH ROW WHEN (NEW.activo AND NOT OLD.activo) EXECUTE FUNCTION perfil_cerrar_sesiones();

-- ── RNF-14: avisar de los cambios ──────────────────────────────────────────
-- Un aviso por centro: al trasladarla, quien la gestionaba también tiene que enterarse.
CREATE FUNCTION perfil_avisar_cambio() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_notify('carrousel_cambios', jsonb_build_object(
            'tema', 'personas', 'persona', NEW.id, 'empresa', NEW.empresa_id, 'centro', c.centro)::text)
     FROM (SELECT NEW.centro_costo_id AS centro UNION SELECT OLD.centro_costo_id) c
    WHERE c.centro IS NOT NULL;
  RETURN NULL;
END;
$$;
CREATE TRIGGER perfil_90_avisar AFTER INSERT OR UPDATE ON perfil
  FOR EACH ROW EXECUTE FUNCTION perfil_avisar_cambio();

-- RP-05: la propia persona, aunque ya no pueda entrar (es lo que tiene que ver), y quien
-- gestiona ese centro. Mirar antes el rol evita preguntar el alcance de toda la plantilla.
CREATE FUNCTION app_lectores_de_perfil(persona uuid, centro uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT persona
  UNION
  SELECT p.id
    FROM centro_costo c JOIN perfil p ON p.empresa_id = c.empresa_id
   WHERE c.id = centro AND rol_es_admin(p.rol) AND admin_alcanza_centro(p.id, c.id)
$$;

REVOKE ALL ON FUNCTION persona_exigir_cambio(uuid), app_persona_cambiar(uuid, text, uuid, boolean),
  perfil_cerrar_sesiones(), perfil_avisar_cambio(), app_lectores_de_perfil(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_persona_cambiar(uuid, text, uuid, boolean), app_lectores_de_perfil(uuid, uuid) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_lectores_de_perfil(uuid, uuid);
DROP TRIGGER perfil_90_avisar ON perfil;
DROP FUNCTION perfil_avisar_cambio();
DROP TRIGGER perfil_20_cerrar_sesiones ON perfil;
DROP FUNCTION perfil_cerrar_sesiones();
DROP FUNCTION app_persona_cambiar(uuid, text, uuid, boolean);
DROP FUNCTION persona_exigir_cambio(uuid);
