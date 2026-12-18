-- Up Migration
-- Fase 2d: invitar usuarios (C3, RN-07, RN-10).
--
-- * Invitar solo deja una fila pendiente. La cuenta y el perfil se crean juntos
--   al aceptar, en una transacción: si algo falla no queda una cuenta huérfana.
-- * Abrir el enlace prueba la posesión del correo, igual que la recuperación.
--   Si el correo lo registró antes otra persona sin verificarlo, se la expulsa.
-- * Al aceptar se vuelve a exigir que quien invitó sea admin activo con ese
--   centro en su alcance: una invitación no sobrevive a su baja.
-- * Orden de bloqueo: el correo (invitacion_bloquear_correo), la fila de cuenta
--   y después las invitaciones.

CREATE TABLE invitacion (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL REFERENCES empresa (id),
  centro_costo_id uuid NOT NULL,
  rol             text NOT NULL CONSTRAINT invitacion_rol_valido CHECK (rol IN ('empleado', 'admin')),
  email           citext NOT NULL
                    CONSTRAINT invitacion_email_normalizado CHECK (
                      email::text <> ''
                      AND email::text = lower(email::text)
                      AND email::text = normalize(email::text, NFC)
                      AND email::text !~ '[[:cntrl:][:space:]]'
                    ),
  nombre          text NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 160),
  invitado_por    uuid NOT NULL,
  token_hash      bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  expira_en       timestamptz NOT NULL,
  aceptada_en     timestamptz,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid,
  UNIQUE (empresa_id, id),
  FOREIGN KEY (empresa_id, centro_costo_id) REFERENCES centro_costo (empresa_id, id),
  FOREIGN KEY (empresa_id, invitado_por) REFERENCES perfil (empresa_id, id)
);
CREATE INDEX invitacion_email_idx ON invitacion (email) WHERE aceptada_en IS NULL;
CREATE INDEX invitacion_centro_idx ON invitacion (centro_costo_id);
CREATE TRIGGER invitacion_00_auditoria BEFORE INSERT OR UPDATE ON invitacion
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();

ALTER TABLE invitacion ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
-- Todo menos token_hash.
GRANT SELECT (id, empresa_id, centro_costo_id, rol, email, nombre, invitado_por, expira_en, aceptada_en, creado_en)
  ON invitacion TO carrousel_app;
CREATE POLICY invitacion_leer ON invitacion FOR SELECT TO carrousel_app
  USING (app_es_admin() AND app_centro_en_subarbol(centro_costo_id));

-- Corta: el enlace da tanto poder sobre la cuenta como el de recuperación.
CREATE FUNCTION invitacion_vigencia() RETURNS interval
LANGUAGE sql IMMUTABLE AS $$ SELECT interval '3 days' $$;

-- Invitar y aceptar van de uno en uno para cada correo: así no quedan dos
-- invitaciones vivas del mismo alcance ni se interbloquean al borrarlas.
CREATE FUNCTION invitacion_bloquear_correo(correo citext) RETURNS void
LANGUAGE sql VOLATILE AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('invitacion:' || correo::text, 0))
$$;

-- ¿Es admin activo, de una empresa activa, con ese centro en su subárbol?
CREATE FUNCTION admin_alcanza_centro(admin uuid, centro uuid) RETURNS boolean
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

-- Invita en nombre de la persona en curso. Sustituye sus invitaciones
-- pendientes al mismo correo dentro de su alcance.
CREATE FUNCTION app_invitacion_crear(correo citext, nombre_invitado text, rol_invitado text, centro uuid, hash bytea)
RETURNS TABLE (id uuid, expira timestamptz, empresa text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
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

-- Anula una invitación pendiente del alcance de la persona en curso.
CREATE FUNCTION app_invitacion_anular(invitacion_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM invitacion i
   WHERE i.id = invitacion_id AND i.aceptada_en IS NULL
     AND app_es_admin() AND app_centro_en_subarbol(i.centro_costo_id);
  RETURN FOUND;
END;
$$;

-- Lo que ve la persona invitada antes de aceptar. Sin filas si el enlace no vale.
CREATE FUNCTION app_invitacion_consultar(hash bytea)
RETURNS TABLE (empresa text, email citext, nombre text, rol text, requiere_contrasena boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.nombre::text, i.email, i.nombre, i.rol,
         NOT EXISTS (SELECT 1 FROM cuenta c WHERE c.email = i.email AND c.email_verificado_en IS NOT NULL)
    FROM invitacion i JOIN empresa e ON e.id = i.empresa_id
   WHERE i.token_hash = hash AND i.aceptada_en IS NULL AND i.expira_en > now()
     AND admin_alcanza_centro(i.invitado_por, i.centro_costo_id)
$$;

-- Acepta: crea o recupera la cuenta del correo y le da el perfil. Cualquier
-- fallo lanza un error, que deshace también la cuenta recién creada.
-- nuevo_hash es obligatorio salvo que la cuenta ya tenga el correo verificado.
CREATE FUNCTION app_invitacion_aceptar(hash bytea, nuevo_hash text)
RETURNS TABLE (usuario_id uuid, hash_vigente text, cuenta_previa boolean, email citext)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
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

REVOKE ALL ON FUNCTION invitacion_bloquear_correo(citext) FROM PUBLIC;
REVOKE ALL ON FUNCTION admin_alcanza_centro(uuid, uuid), app_invitacion_crear(citext, text, text, uuid, bytea),
  app_invitacion_anular(uuid), app_invitacion_consultar(bytea), app_invitacion_aceptar(bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_invitacion_crear(citext, text, text, uuid, bytea), app_invitacion_anular(uuid),
  app_invitacion_consultar(bytea), app_invitacion_aceptar(bytea, text) TO carrousel_app;

-- Down Migration
DROP FUNCTION app_invitacion_aceptar(bytea, text);
DROP FUNCTION app_invitacion_consultar(bytea);
DROP FUNCTION app_invitacion_anular(uuid);
DROP FUNCTION app_invitacion_crear(citext, text, text, uuid, bytea);
DROP FUNCTION admin_alcanza_centro(uuid, uuid);
DROP FUNCTION invitacion_bloquear_correo(citext);
DROP FUNCTION invitacion_vigencia();
DROP TABLE invitacion;
