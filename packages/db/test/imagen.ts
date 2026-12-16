/**
 * Misma imagen que deploy/docker-compose.dev.yml.
 * imresamu/postgis es la variante multi-arquitectura (amd64 y arm64) que publica
 * un mantenedor de docker-postgis; postgis/postgis solo tiene amd64.
 */
export const IMAGEN_POSTGRES = "imresamu/postgis:17-3.5";
