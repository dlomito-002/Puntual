-- Up Migration
-- Fase 7a: aviso en tiempo real al crear, renombrar o mover centros de costo.
--
-- Hasta ahora los centros solo se escribían por SQL; el importador de CECO los crea y los mueve
-- con la empresa en marcha. Mover un centro cambia el alcance de los admins de toda esa rama
-- (RN-02), y su nombre sale en casi todas las pantallas: se avisa a toda la empresa, con persona
-- a NULL, y la API pregunta a app_lectores_de_empresa. pg_notify agrupa los avisos iguales de una
-- transacción, así que una importación entera da uno solo.
-- El jefe (RN-05) y la ruta, que se recalcula sola al mover, no avisan.
CREATE FUNCTION centro_costo_avisar_cambio() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_notify('carrousel_cambios',
    jsonb_build_object('tema', 'centros', 'persona', NULL, 'empresa', NEW.empresa_id)::text);
  RETURN NULL;
END;
$$;
CREATE TRIGGER centro_costo_90_avisar AFTER INSERT OR UPDATE OF codigo, nombre, padre_id ON centro_costo
  FOR EACH ROW EXECUTE FUNCTION centro_costo_avisar_cambio();

-- Down Migration
DROP TRIGGER centro_costo_90_avisar ON centro_costo;
DROP FUNCTION centro_costo_avisar_cambio();
