-- Up Migration
-- Fase 1a: entidades de organización (docs/02-modelo-de-dominio.md).
--
-- RN-01 / RNF-02: toda relación entre entidades de negocio incluye empresa_id
-- en una clave foránea compuesta (empresa_id, x_id) → (empresa_id, id). Así es
-- imposible enlazar filas de empresas distintas, aunque escriba un superusuario.
--
-- RN-09 / RNF-09: las claves foráneas son NO ACTION: no se puede borrar una
-- fila referenciada.

-- ── Auditoría (RNF-10) ──────────────────────────────────────────────────────
-- creado_en, actualizado_en y actualizado_por los fija siempre el servidor.
-- actualizado_por sale de app.usuario_id (lo fija la API por transacción);
-- vacío = proceso del sistema.
CREATE FUNCTION auditoria_fijar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.creado_en := now();
  ELSE
    NEW.creado_en := OLD.creado_en;
  END IF;
  NEW.actualizado_en := clock_timestamp();
  NEW.actualizado_por := nullif(current_setting('app.usuario_id', true), '')::uuid;
  RETURN NEW;
END;
$$;

-- ── Validación de zona horaria IANA ────────────────────────────────────────
CREATE FUNCTION es_zona_horaria_valida(zona text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = zona);
$$;

-- ── Empresa ────────────────────────────────────────────────────────────────
CREATE TABLE empresa (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo                      citext NOT NULL UNIQUE CHECK (btrim(codigo::text) <> ''),
  nombre                      citext NOT NULL CHECK (btrim(nombre::text) <> ''),
  nombre_comercial            text,
  activa                      boolean NOT NULL DEFAULT true,
  zona_horaria                text NOT NULL DEFAULT 'America/Guatemala'
                                CONSTRAINT empresa_zona_horaria_valida CHECK (es_zona_horaria_valida(zona_horaria)),
  gps_precision_maxima_metros integer NOT NULL DEFAULT 100
                                CHECK (gps_precision_maxima_metros BETWEEN 10 AND 1000),
  creado_en                   timestamptz NOT NULL DEFAULT now(),
  actualizado_en              timestamptz NOT NULL DEFAULT now(),
  actualizado_por             uuid
);

-- ── Centro de costo (RN-02) ────────────────────────────────────────────────
-- ruta incluye al propio centro: raíz.….padre.centro. Etiqueta = id sin guiones.
CREATE TABLE centro_costo (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL REFERENCES empresa (id),
  codigo          citext NOT NULL CHECK (btrim(codigo::text) <> ''),
  nombre          citext NOT NULL CHECK (btrim(nombre::text) <> ''),
  padre_id        uuid CONSTRAINT centro_costo_no_es_su_padre CHECK (padre_id <> id),
  ruta            ltree NOT NULL,
  jefe_id         uuid,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid,
  UNIQUE (empresa_id, id),
  UNIQUE (empresa_id, codigo),
  FOREIGN KEY (empresa_id, padre_id) REFERENCES centro_costo (empresa_id, id)
);
CREATE INDEX centro_costo_ruta_idx ON centro_costo USING gist (ruta);
CREATE INDEX centro_costo_padre_idx ON centro_costo (padre_id);

CREATE FUNCTION centro_costo_etiqueta(id uuid) RETURNS ltree
LANGUAGE sql IMMUTABLE AS $$ SELECT replace(id::text, '-', '_')::ltree $$;

-- 31 ancestros + el propio centro.
CREATE FUNCTION centro_costo_profundidad_maxima() RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT 32 $$;

-- BEFORE: calcula la ruta al crear o al cambiar de padre; impide escribirla a mano.
CREATE FUNCTION centro_costo_calcular_ruta() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ruta_padre ltree;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.padre_id IS NOT DISTINCT FROM OLD.padre_id THEN
    -- Solo la propagación interna (desde otro trigger) puede cambiar la ruta.
    IF NEW.ruta IS DISTINCT FROM OLD.ruta AND pg_trigger_depth() = 1 THEN
      RAISE EXCEPTION 'RN-02: la ruta de un centro la mantiene el sistema'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'centro_costo_ruta_sistema';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.padre_id IS NULL THEN
    NEW.ruta := centro_costo_etiqueta(NEW.id);
  ELSE
    SELECT ruta INTO ruta_padre FROM centro_costo WHERE id = NEW.padre_id;
    -- Si el padre no existe, la clave foránea lo rechazará después.
    IF ruta_padre IS NOT NULL AND ruta_padre ~ ('*.' || centro_costo_etiqueta(NEW.id)::text || '.*')::lquery THEN
      RAISE EXCEPTION 'RN-02: un centro no puede moverse dentro de su propio subárbol'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'centro_costo_sin_ciclos';
    END IF;
    NEW.ruta := ruta_padre || centro_costo_etiqueta(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

-- AFTER: al mover un centro, reescribe la ruta de todo su subárbol.
CREATE FUNCTION centro_costo_propagar_ruta() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE centro_costo
     SET ruta = NEW.ruta || subpath(ruta, nlevel(OLD.ruta))
   WHERE ruta <@ OLD.ruta
     AND id <> NEW.id;
  RETURN NULL;
END;
$$;

-- Comprueba la profundidad después de calcular y propagar (incluye descendientes movidos).
CREATE FUNCTION centro_costo_validar_profundidad() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF nlevel(NEW.ruta) > centro_costo_profundidad_maxima() THEN
    RAISE EXCEPTION 'RN-02: el árbol de centros admite como máximo % niveles', centro_costo_profundidad_maxima()
      USING ERRCODE = 'check_violation', CONSTRAINT = 'centro_costo_profundidad';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER centro_costo_10_ruta
  BEFORE INSERT OR UPDATE ON centro_costo
  FOR EACH ROW EXECUTE FUNCTION centro_costo_calcular_ruta();

CREATE TRIGGER centro_costo_20_propagar
  AFTER UPDATE OF padre_id ON centro_costo
  FOR EACH ROW WHEN (OLD.padre_id IS DISTINCT FROM NEW.padre_id)
  EXECUTE FUNCTION centro_costo_propagar_ruta();

CREATE TRIGGER centro_costo_30_profundidad
  AFTER INSERT OR UPDATE OF ruta, padre_id ON centro_costo
  FOR EACH ROW EXECUTE FUNCTION centro_costo_validar_profundidad();

-- ── Puesto ─────────────────────────────────────────────────────────────────
CREATE TABLE puesto (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL REFERENCES empresa (id),
  nombre          citext NOT NULL CHECK (char_length(btrim(nombre::text)) BETWEEN 1 AND 120),
  descripcion     text,
  activo          boolean NOT NULL DEFAULT true,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid,
  UNIQUE (empresa_id, id),
  UNIQUE (empresa_id, nombre)
);

-- ── Perfil ─────────────────────────────────────────────────────────────────
-- id = identidad de la cuenta de acceso (la tabla de cuentas llega en la Fase 2).
-- rol, empresa y centro solo los fija el sistema (RN-07): se refuerza con
-- permisos en la Fase 1b.
CREATE TABLE perfil (
  id              uuid PRIMARY KEY,
  empresa_id      uuid NOT NULL REFERENCES empresa (id),
  centro_costo_id uuid NOT NULL,
  rol             text NOT NULL CONSTRAINT perfil_rol_valido CHECK (rol IN ('empleado', 'admin')),
  email           citext NOT NULL UNIQUE CHECK (btrim(email::text) <> ''),
  nombre_completo citext NOT NULL CHECK (char_length(btrim(nombre_completo::text)) BETWEEN 1 AND 160),
  puesto_id       uuid,
  puesto          text,
  activo          boolean NOT NULL DEFAULT true,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid,
  UNIQUE (empresa_id, id),
  FOREIGN KEY (empresa_id, centro_costo_id) REFERENCES centro_costo (empresa_id, id),
  FOREIGN KEY (empresa_id, puesto_id) REFERENCES puesto (empresa_id, id)
);
CREATE INDEX perfil_centro_idx ON perfil (centro_costo_id);

-- El jefe se enlaza ahora que existe perfil (dependencia circular).
ALTER TABLE centro_costo
  ADD FOREIGN KEY (empresa_id, jefe_id) REFERENCES perfil (empresa_id, id);

-- ── Parque ─────────────────────────────────────────────────────────────────
CREATE TABLE parque (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL REFERENCES empresa (id),
  codigo          citext NOT NULL CHECK (btrim(codigo::text) <> ''),
  nombre          citext NOT NULL CHECK (btrim(nombre::text) <> ''),
  direccion       text,
  latitud         numeric(9, 6) NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud        numeric(9, 6) NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  radio_metros    integer NOT NULL DEFAULT 100 CHECK (radio_metros BETWEEN 1 AND 10000),
  centro_costo_id uuid NOT NULL,
  activo          boolean NOT NULL DEFAULT true,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid,
  UNIQUE (empresa_id, id),
  UNIQUE (empresa_id, codigo),
  FOREIGN KEY (empresa_id, centro_costo_id) REFERENCES centro_costo (empresa_id, id)
);

-- ── Centros de costo habilitados por parque ───────────────────────────────
-- La sincronización con parque.centro_costo_id (RN-06) llega en la Fase 1d.
CREATE TABLE parque_centro (
  empresa_id      uuid NOT NULL REFERENCES empresa (id),
  parque_id       uuid NOT NULL,
  centro_costo_id uuid NOT NULL,
  principal       boolean NOT NULL DEFAULT false,
  activo          boolean NOT NULL DEFAULT true,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid,
  PRIMARY KEY (parque_id, centro_costo_id),
  FOREIGN KEY (empresa_id, parque_id) REFERENCES parque (empresa_id, id),
  FOREIGN KEY (empresa_id, centro_costo_id) REFERENCES centro_costo (empresa_id, id)
);
CREATE INDEX parque_centro_centro_idx ON parque_centro (centro_costo_id);

-- ── Triggers de auditoría ─────────────────────────────────────────────────
CREATE TRIGGER empresa_00_auditoria BEFORE INSERT OR UPDATE ON empresa
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();
CREATE TRIGGER centro_costo_00_auditoria BEFORE INSERT OR UPDATE ON centro_costo
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();
CREATE TRIGGER puesto_00_auditoria BEFORE INSERT OR UPDATE ON puesto
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();
CREATE TRIGGER perfil_00_auditoria BEFORE INSERT OR UPDATE ON perfil
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();
CREATE TRIGGER parque_00_auditoria BEFORE INSERT OR UPDATE ON parque
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();
CREATE TRIGGER parque_centro_00_auditoria BEFORE INSERT OR UPDATE ON parque_centro
  FOR EACH ROW EXECUTE FUNCTION auditoria_fijar();

-- Down Migration
DROP TABLE parque_centro;
DROP TABLE parque;
ALTER TABLE centro_costo DROP CONSTRAINT centro_costo_empresa_id_jefe_id_fkey;
DROP TABLE perfil;
DROP TABLE puesto;
DROP TABLE centro_costo;
DROP TABLE empresa;
DROP FUNCTION centro_costo_validar_profundidad();
DROP FUNCTION centro_costo_propagar_ruta();
DROP FUNCTION centro_costo_calcular_ruta();
DROP FUNCTION centro_costo_profundidad_maxima();
DROP FUNCTION centro_costo_etiqueta(uuid);
DROP FUNCTION es_zona_horaria_valida(text);
DROP FUNCTION auditoria_fijar();
