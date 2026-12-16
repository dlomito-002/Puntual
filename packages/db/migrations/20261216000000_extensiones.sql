-- Up Migration
-- RN-02: árbol de centros de costo (ruta de ancestros).
CREATE EXTENSION IF NOT EXISTS ltree;
-- RN-13: distancia sobre la esfera terrestre para la geocerca.
CREATE EXTENSION IF NOT EXISTS postgis;
-- RN-24: restricciones de exclusión sobre rangos (sin solapes).
CREATE EXTENSION IF NOT EXISTS btree_gist;
-- Doc 02: códigos, nombres y correos sin distinguir mayúsculas.
CREATE EXTENSION IF NOT EXISTS citext;

-- Down Migration
DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS btree_gist;
DROP EXTENSION IF EXISTS postgis;
DROP EXTENSION IF EXISTS ltree;
