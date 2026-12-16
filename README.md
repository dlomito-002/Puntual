# Carrousel

Control de asistencia con geocerca y aprobación de horas extras para personal de campo.

- Especificación funcional: [`docs/`](docs/README.md) (manda sobre cualquier otro documento).
- Stack y decisiones técnicas: [`docs/carrousel-stack-e-implementacion.md`](docs/carrousel-stack-e-implementacion.md).

## Requisitos

- Node 24+ y pnpm 10
- Docker (las pruebas levantan Postgres + PostGIS con Testcontainers)

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm install` | Instala dependencias |
| `pnpm lint` | Análisis estático (incluye la regla de capas RNF-19) |
| `pnpm typecheck` | Comprobación de tipos en todos los paquetes |
| `pnpm test` / `pnpm test:coverage` | Pruebas (contra un Postgres real) y cobertura ≥ 80 % |
| `pnpm db:up` / `pnpm db:down` | Postgres local de desarrollo |
| `DATABASE_URL=… pnpm db:migrate` | Aplica las migraciones (ver `.env.example`) |
| `pnpm --filter @carrousel/api dev` | Levanta la API en modo desarrollo (ver `.env.example`) |

### Rol de la aplicación

Las migraciones crean el rol de grupo `carrousel_app` (sin login, sin dueño de tablas, sujeto a RLS). La API se conecta con un usuario de login miembro de ese rol, que se crea una vez por entorno:

```sql
CREATE ROLE carrousel_api LOGIN PASSWORD '…' IN ROLE carrousel_app;
```

En cada petición la API fija solo `app.usuario_id` (`set_config('app.usuario_id', $1, true)`); la empresa, el rol y el alcance se leen del perfil vigente en la base de datos.

## Estructura

```
apps/
  api/       API NestJS (Fastify): guard de sesión, envoltorio { ok, datos | error }
packages/
  dominio/   Reglas de negocio puras, sin I/O (RNF-19)
  db/        Migraciones SQL versionadas (RNF-12), RLS y arnés de pruebas (`@carrousel/db/pruebas`)
deploy/      docker-compose de desarrollo
docs/        Especificación funcional y plan
```

Las pruebas citan la regla que verifican en su nombre, p. ej. `it('RN-15: …')`.
