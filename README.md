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

## Estructura

```
packages/
  dominio/   Reglas de negocio puras, sin I/O (RNF-19)
  db/        Migraciones SQL versionadas (RNF-12) y arnés de pruebas
deploy/      docker-compose de desarrollo
docs/        Especificación funcional y plan
```

Las pruebas citan la regla que verifican en su nombre, p. ej. `it('RN-15: …')`.
