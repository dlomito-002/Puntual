-- Up Migration
-- Fase 6d: el super admin crea y edita los parques de su empresa y decide qué centros de costo
-- se habilitan en cada uno (C6). Nadie más, tampoco un admin en su subárbol (decisión del 2026-12-20).
--
-- * Un parque no se borra, porque tiene jornadas: se desactiva (RN-17).
-- * El centro principal se cambia desde el parque; parque_10_sincronizar_principal desactiva el
--   anterior sin borrarlo (RN-06).
-- * Orden de bloqueo: la fila de perfil de quien gestiona, después el parque y después sus centros.
--   Quien marca la entrada bloquea el parque (FOR SHARE), así que espera y usa el resultado.

CREATE FUNCTION parque_exigir_superadmin() RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT app_es_superadmin() THEN
    RAISE EXCEPTION 'RP-01: solo un super admin gestiona los parques'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'parque_solo_superadmin';
  END IF;
END;
$$;

CREATE FUNCTION parque_exigir_centro(centro uuid) RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF centro IS NULL OR NOT admin_alcanza_centro(nullif(current_setting('app.usuario_id', true), '')::uuid, centro) THEN
    RAISE EXCEPTION 'RN-01: el centro no es de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'parque_centro_en_alcance';
  END IF;
END;
$$;

-- Antes de bloquear, para que quien no puede no haga esperar a nadie; y otra vez con su perfil
-- ya bloqueado, porque pudo dejar de ser super admin mientras esperaba (permiso vigente, 6c).
CREATE FUNCTION app_parque_crear(codigo_nuevo text, nombre_nuevo text, direccion_nueva text, latitud_nueva numeric,
                                 longitud_nueva numeric, radio_nuevo integer, centro_nuevo uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  nuevo uuid;
BEGIN
  PERFORM parque_exigir_superadmin();
  PERFORM admin_fijar_perfil();
  PERFORM parque_exigir_superadmin();
  IF centro_nuevo IS NOT NULL THEN
    PERFORM parque_exigir_centro(centro_nuevo);
  END IF;

  INSERT INTO parque (empresa_id, codigo, nombre, direccion, latitud, longitud, radio_metros, centro_costo_id)
  SELECT ctx.empresa_id, codigo_nuevo, nombre_nuevo, nullif(btrim(direccion_nueva), ''), latitud_nueva, longitud_nueva,
         radio_nuevo, centro_nuevo
    FROM app_contexto() ctx
  RETURNING id INTO nuevo;
  RETURN nuevo;
END;
$$;

-- NULL: ese valor se queda como está, para que dos super admins no se pisen lo que no tocaron.
-- Una dirección vacía borra la que había.
--
-- Quien crea una solicitud bloquea un centro del parque (FOR SHARE) y después, por la clave
-- foránea, el parque (FOR KEY SHARE): el orden contrario a este. Para no interbloquearse:
-- * el parque se bloquea con FOR NO KEY UPDATE, que no choca con las claves foráneas;
-- * el principal solo se escribe si cambia, porque su sincronización bloquea los centros;
-- * el código va el último: es clave única, y escribirlo toma FOR UPDATE.
CREATE FUNCTION app_parque_editar(parque uuid, codigo_nuevo text, nombre_nuevo text, direccion_nueva text,
                                  latitud_nueva numeric, longitud_nueva numeric, radio_nuevo integer, centro_nuevo uuid,
                                  activo_nuevo boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM parque_exigir_superadmin();
  PERFORM admin_fijar_perfil();
  PERFORM parque_exigir_superadmin();
  PERFORM 1 FROM parque p
    WHERE p.id = parque AND p.empresa_id = (SELECT ctx.empresa_id FROM app_contexto() ctx)
      FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RN-01: el parque no es de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'parque_en_alcance';
  END IF;
  IF centro_nuevo IS NOT NULL THEN
    PERFORM parque_exigir_centro(centro_nuevo);
  END IF;

  UPDATE parque p
     SET nombre = COALESCE(nombre_nuevo, p.nombre::text),
         direccion = CASE WHEN direccion_nueva IS NULL THEN p.direccion ELSE nullif(btrim(direccion_nueva), '') END,
         latitud = COALESCE(latitud_nueva, p.latitud),
         longitud = COALESCE(longitud_nueva, p.longitud),
         radio_metros = COALESCE(radio_nuevo, p.radio_metros),
         activo = COALESCE(activo_nuevo, p.activo)
   WHERE p.id = parque
     AND (COALESCE(nombre_nuevo, p.nombre::text),
          CASE WHEN direccion_nueva IS NULL THEN p.direccion ELSE nullif(btrim(direccion_nueva), '') END,
          round(COALESCE(latitud_nueva, p.latitud), 6), round(COALESCE(longitud_nueva, p.longitud), 6),
          COALESCE(radio_nuevo, p.radio_metros), COALESCE(activo_nuevo, p.activo))
         IS DISTINCT FROM (p.nombre::text, p.direccion, p.latitud, p.longitud, p.radio_metros, p.activo);

  UPDATE parque p SET centro_costo_id = centro_nuevo
   WHERE p.id = parque AND p.centro_costo_id <> centro_nuevo;

  UPDATE parque p SET codigo = codigo_nuevo
   WHERE p.id = parque AND p.codigo::text <> codigo_nuevo;
END;
$$;

-- C6: añade, activa o desactiva un centro adicional. El principal no se desactiva desde aquí
-- (parque_centro_principal_activo), y desactivar uno que no estaba no lo añade.
CREATE FUNCTION app_parque_centro_cambiar(parque uuid, centro uuid, activo_nuevo boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM parque_exigir_superadmin();
  PERFORM admin_fijar_perfil();
  PERFORM parque_exigir_superadmin();
  PERFORM 1 FROM parque p
    WHERE p.id = parque AND p.empresa_id = (SELECT ctx.empresa_id FROM app_contexto() ctx)
      FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RN-01: el parque no es de la empresa'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'parque_en_alcance';
  END IF;
  PERFORM parque_exigir_centro(centro);

  IF activo_nuevo THEN
    INSERT INTO parque_centro (empresa_id, parque_id, centro_costo_id)
    SELECT p.empresa_id, p.id, centro FROM parque p WHERE p.id = parque
    ON CONFLICT (parque_id, centro_costo_id) DO UPDATE SET activo = true WHERE NOT parque_centro.activo;
  ELSIF NOT activo_nuevo THEN
    UPDATE parque_centro pc SET activo = false WHERE pc.parque_id = parque AND pc.centro_costo_id = centro AND pc.activo;
  END IF;
END;
$$;

-- ── RNF-14: avisar de los cambios ──────────────────────────────────────────
-- Un aviso por centro habilitado: a quien trabaja en él o lo gestiona (app_lectores_de_centro).
-- SECURITY DEFINER: tiene que ver todos los centros del parque, escriba quien escriba.
CREATE FUNCTION parque_avisar_cambio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_notify('carrousel_cambios', jsonb_build_object(
            'tema', 'parques', 'persona', NULL, 'empresa', NEW.empresa_id, 'centro', pc.centro_costo_id)::text)
     FROM parque_centro pc
    WHERE pc.parque_id = NEW.id AND pc.activo;
  RETURN NULL;
END;
$$;
CREATE TRIGGER parque_90_avisar AFTER INSERT OR UPDATE ON parque
  FOR EACH ROW EXECUTE FUNCTION parque_avisar_cambio();

-- También cuando un centro deja de estar habilitado: su gente tiene que quitar el parque de la lista.
CREATE FUNCTION parque_centro_avisar_cambio() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_notify('carrousel_cambios', jsonb_build_object(
            'tema', 'parques', 'persona', NULL, 'empresa', NEW.empresa_id, 'centro', c.centro)::text)
     FROM (SELECT NEW.centro_costo_id AS centro UNION SELECT OLD.centro_costo_id) c
    WHERE c.centro IS NOT NULL;
  RETURN NULL;
END;
$$;
CREATE TRIGGER parque_centro_90_avisar AFTER INSERT OR UPDATE ON parque_centro
  FOR EACH ROW EXECUTE FUNCTION parque_centro_avisar_cambio();

-- RP-05: quien trabaja en el centro y quien lo gestiona. Como un parque avisa por cada centro
-- habilitado, le llega a todo el que lo lee (app_parque_en_alcance), y también a quien gestiona
-- a la gente que marca allí, que ve el parque en sus jornadas y solicitudes.
CREATE FUNCTION app_lectores_de_centro(centro uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id
    FROM centro_costo c
    JOIN empresa e         ON e.id = c.empresa_id AND e.activa
    JOIN perfil p          ON p.empresa_id = c.empresa_id AND p.activo
    JOIN centro_costo suyo ON suyo.id = p.centro_costo_id
   WHERE c.id = centro
     AND (p.centro_costo_id = c.id OR (rol_es_admin(p.rol) AND c.ruta <@ rol_alcance(p.rol, suyo.ruta)))
$$;

REVOKE ALL ON FUNCTION parque_exigir_superadmin(), parque_exigir_centro(uuid),
  app_parque_crear(text, text, text, numeric, numeric, integer, uuid),
  app_parque_editar(uuid, text, text, text, numeric, numeric, integer, uuid, boolean),
  app_parque_centro_cambiar(uuid, uuid, boolean), parque_avisar_cambio(), parque_centro_avisar_cambio(),
  app_lectores_de_centro(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_parque_crear(text, text, text, numeric, numeric, integer, uuid),
  app_parque_editar(uuid, text, text, text, numeric, numeric, integer, uuid, boolean),
  app_parque_centro_cambiar(uuid, uuid, boolean), app_lectores_de_centro(uuid) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_lectores_de_centro(uuid);
DROP TRIGGER parque_centro_90_avisar ON parque_centro;
DROP FUNCTION parque_centro_avisar_cambio();
DROP TRIGGER parque_90_avisar ON parque;
DROP FUNCTION parque_avisar_cambio();
DROP FUNCTION app_parque_centro_cambiar(uuid, uuid, boolean);
DROP FUNCTION app_parque_editar(uuid, text, text, text, numeric, numeric, integer, uuid, boolean);
DROP FUNCTION app_parque_crear(text, text, text, numeric, numeric, integer, uuid);
DROP FUNCTION parque_exigir_centro(uuid);
DROP FUNCTION parque_exigir_superadmin();
