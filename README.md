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
| `pnpm --filter @carrousel/web dev` | Levanta la web en http://localhost:5173, con la API detrás de `/api` |
| `pnpm build` | Compila la web en `apps/web/dist` |
| `DATABASE_URL=… pnpm importar-centros --empresa … --archivo …` | Carga los centros de costo de un CSV (ver [Herramientas](#herramientas)) |

Si los puertos 3000 o 5173 están ocupados, arranca la API con otro `PUERTO` y la web con `URL_API_LOCAL=http://127.0.0.1:3100 pnpm --filter @carrousel/web dev --port 5273`. Ajusta también `URL_APP` y `ORIGENES_PERMITIDOS`.

### Servir la web en producción

La web y la API van en el **mismo origen**, para que la cookie de sesión sea de primera parte. El proxy con TLS debe:

- servir `apps/web/dist` y devolver `index.html` en las rutas que no sean archivos;
- pasar `/api/*` a la API quitando el prefijo `/api`;
- no retener las respuestas de `/api/avisos` (es un canal que queda abierto) ni cortarlas antes de 60 s sin datos, y servir HTTP/2: con HTTP/1.1 el navegador solo abre 6 conexiones por sitio y cada pestaña ocupa una;
- añadir `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` y `Content-Security-Policy: frame-ancestors 'none'` (el resto de la política ya va en `index.html`).

Y la API necesita:

- `PROXIES_CONFIABLES` con el número de proxies que hay delante. Con 0, todas las personas comparten la IP del proxy y el límite de intentos las bloquea a todas.
- `ORIGENES_PERMITIDOS` y `URL_APP` con el origen de la web. Sin el primero se rechaza toda escritura.
- `COOKIE_SEGURA` sin definir (vale `true`).
- `LIMITE_AUTH_POR_MINUTO` acorde a cuántas personas pueden iniciar sesión a la vez desde la misma wifi (por defecto, 10 por minuto).
- `DATABASE_URL` directa a Postgres o por un PgBouncer en modo sesión: los avisos en tiempo real usan `LISTEN`.

La ubicación solo funciona con HTTPS o en `localhost`.

### Rol de la aplicación

Las migraciones crean el rol de grupo `carrousel_app` (sin login, sin dueño de tablas, sujeto a RLS). La API se conecta con un usuario de login miembro de ese rol, que se crea una vez por entorno:

```sql
CREATE ROLE carrousel_api LOGIN PASSWORD '…' IN ROLE carrousel_app;
```

En cada petición la API fija solo `app.usuario_id` (`set_config('app.usuario_id', $1, true)`); la empresa, el rol y el alcance se leen del perfil vigente en la base de datos.

## Herramientas

Comandos para quien opera el servidor (docs/04, E). No forman parte de la app.

### Importar centros de costo

```sh
DATABASE_URL=postgres://<usuario de las migraciones>@servidor/carrousel \
  pnpm importar-centros --empresa <código de la empresa> --archivo centros.csv [--aplicar]
```

- El CSV va en UTF-8 (con o sin BOM), separado por comas y con la cabecera `codigo,nombre,padre`, en cualquier orden. `padre` es el código del centro del que cuelga; vacío, es una raíz.
- Es idempotente: crea los centros nuevos, renombra y mueve los que ya existen (por código, sin distinguir mayúsculas) y deja como están los que no vienen. No borra ninguno.
- **Sin `--aplicar` solo simula**: ensaya la carga entera en la base de datos, enseña qué cambiaría y no guarda nada. Con `--aplicar` lo guarda todo en una sola transacción, o nada si algo falla.
- Antes de tocar nada valida el árbol que quedaría, con los centros que no vienen: códigos repetidos, padres que no existen, ciclos y más de 32 niveles (RN-02).
- `DATABASE_URL` es la del usuario de las migraciones: el RLS está forzado también para el dueño de las tablas, así que el usuario de la API no puede.
- Las rutas relativas del archivo se leen desde la carpeta en la que se lanza el comando.

## Estructura

```
apps/
  api/       API NestJS (Fastify): guard de sesión, envoltorio { ok, datos | error }
  web/       App React (Vite), instalable en el móvil
  herramientas/  Comandos para operar el sistema: importador de centros de costo
packages/
  esquemas/  Contrato entre la API y la web: respuestas (Zod) y códigos de error (RNF-22)
  dominio/   Reglas de negocio puras, sin I/O (RNF-19)
  db/        Migraciones SQL versionadas (RNF-12), RLS y arnés de pruebas (`@carrousel/db/pruebas`)
deploy/      docker-compose de desarrollo
docs/        Especificación funcional y plan
```

Las pruebas citan la regla que verifican en su nombre, p. ej. `it('RN-15: …')`.
