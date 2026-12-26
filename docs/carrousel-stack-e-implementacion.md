# Carrousel: stack tecnológico e implementación por función

> **Alcance de este documento.** Está basado solo en el `README.md` de la especificación funcional (índice y glosario). Los documentos 02 a 07 no se revisaron. Donde una decisión depende de una regla `RN-xx` o `RNF-xx` que no conozco, aparece marcada como **[Confirmar]**.

> **Decisiones confirmadas (2026-12-16) que prevalecen sobre este documento.** Ante cualquier conflicto manda la especificación (01–07).
> - Cliente: React + Vite (PWA) empaquetado con **Capacitor** para el APK Android (RNF-17).
> - Autenticación: sesiones propias (argon2, cookie `HttpOnly`) **más** Google OAuth con PKCE y recuperación por correo (RNF-08).
> - **Sin cola offline** de marcajes en v1: la hora la fija el servidor (RN-17).
> - **Sin Redis, BullMQ, Web Push ni XLSX** por ahora. Tiempo real con `LISTEN/NOTIFY` de Postgres → SSE.
> - Zona horaria: solo la de la empresa. Los marcajes fuera de la geocerca se aceptan y quedan marcados (RN-13); la precisión GPS genera la incidencia `gps_impreciso`, no bloquea.
> - Revisa solicitudes cualquier admin del subárbol, nunca la propia (RN-30).
> - Alcance de parques: un **empleado** solo ve los parques donde su CECO está habilitado (principal o adicional activo); un **admin**, además, los de su subárbol.
> - Autorizador (RN-04): si la persona es jefa de su propio centro, su autorizador es el jefe del ancestro más cercano.
> - Invitaciones (C3): la cuenta y el perfil se crean cuando la persona acepta el enlace del correo (3 días, un solo uso), no al invitar. El admin puede ver y anular las pendientes de su subárbol.
> - Correo confirmado: para solicitar el alta (A4) hay que confirmar antes el correo con un enlace, abierto con la sesión iniciada. Una invitación aceptada, la recuperación de contraseña y Google (Gmail o Workspace) también lo confirman.
> - Altas (A4, C2): hay como mucho una solicitud pendiente por cuenta y enviar otra la sustituye. Cualquier admin de la empresa ve las pendientes y puede resolverlas, asignando un centro de su subárbol.
> - Horas trabajadas (B1): la semana empieza en lunes, un turno que cruza la medianoche se reparte entre los dos días y la jornada en curso no suma hasta cerrarla.
> - Mapa de marcaje (B2): croquis propio con la geocerca y la posición a escala, sin calles, para no enviar la ubicación a un proveedor externo.
> - Jornada abierta de una persona desactivada: la cierra un admin con un ajuste y su motivo (Fase 5).
> - Ajustes (5c): tras corregir una jornada solo se muestran las incidencias de las horas nuevas; las anteriores quedan en el historial. Un admin puede ajustar la suya, con motivo y a su nombre.
> - Roles (5e): cada admin está limitado a su subárbol y un **super admin** controla toda su empresa. Al migrar, los admins activos de un centro raíz pasan a ser super admins. El dueño de la plataforma, que crea y supervisa empresas, queda para una fase propia (2026-12-19).
> - Personas (6c): el super admin cambia el rol y el centro de los demás, los da de baja y los reactiva, nunca a sí mismo. Al reactivar hay que volver a iniciar sesión (2026-12-20).
> - Parques (6d): solo el super admin crea y edita parques y habilita sus centros de costo (C6), también lo que docs/03 daba a cada admin en su subárbol (2026-12-20).
> - Herramientas (7): son comandos de terminal para quien opera el servidor. El importador de CECO crea, renombra y mueve centros por código y no borra ninguno; sin `--aplicar` solo simula. La consola de pruebas también va en la terminal (2026-12-20). El verificador compara la base de datos desplegada con una foto del esquema guardada en el repositorio (2026-12-21).
> - APK (8): abre la web publicada en vez de llevar las pantallas dentro, para que cada mejora llegue sin reinstalar. Capacitor no recomienda ese modo en producción (`server.url`) y Google Play podría rechazarlo: se reparte como instalable directo. El identificador `com.carrousel.app` es provisional hasta que haya dominio (2026-12-23). Entrar con Google sale al navegador del teléfono y vuelve con un código; los enlaces de los correos se abren en la app (8b).
> - Configuración de la empresa (C7): solo la cambia un super admin. Un cambio de zona horaria vale desde la próxima entrada: lo ya marcado conserva su horario (2026-12-19).
> - Horas extras (B3): se pueden solicitar antes de hacerlas. Si una jornada respalda la solicitud, el lugar es el de esa jornada (2026-12-18).
> - Horas extra detectadas (B4): una solicitud hecha por adelantado cubre las horas de la jornada aunque no esté ligada a ella; solo se propone lo que falte por pedir, si son 15 minutos seguidos o más (2026-12-19).
> - Reporte de horas extras (C8): por periodo, con el mes en curso por defecto. El CSV va separado por comas y en UTF-8, como lo abre Excel en Guatemala (2026-12-19).
> - Super admin único: nadie revisa sus propias horas extras (RN-28), así que conviene que cada empresa tenga dos super admins. La app avisa a quien no tiene quien se las revise (2026-12-18).
> - No hay sistema anterior: no se migran datos (se descarta la sección 5.15).
> - Imagen de Postgres: `imresamu/postgis` (multi-arquitectura).

---

## 1. Decisiones de partida

| Decisión | Elección |
|---|---|
| Cliente de marcaje | PWA / web móvil |
| Lenguaje | TypeScript en todo el sistema |
| Despliegue | Servidor propio (on-premise), empaquetado en contenedores |
| Objetivo de producto | SaaS multiempresa que debe poder escalar |

## 2. Stack

| Capa | Tecnología | Motivo |
|---|---|---|
| Base de datos | **PostgreSQL 16+** con extensiones `ltree` y `postgis` | Árbol de centros de costo, aislamiento por empresa con RLS, zonas horarias y geocercas en SQL |
| Backend | **NestJS** (adaptador Fastify) | Módulos, guards y pipes encajan con roles, permisos y validación |
| Acceso a datos | **Drizzle ORM** (o Kysely) más migraciones SQL a mano | Control del SQL para RLS, `ltree` y PostGIS |
| Validación | **Zod** (paquete compartido) | Una sola definición de cada regla para API y frontend |
| Frontend | **React + Vite + TanStack Query + React Router** | Aplicación de panel y PWA en la misma base de código |
| PWA | **Workbox** (service worker) | Instalable, cola offline de marcajes, push web |
| Tiempo real | **SSE** (o WebSocket) más **Redis** pub/sub | Refrescar solicitudes e incidencias al instante |
| Tareas | **BullMQ** (sobre Redis) | Detección de incidencias, cierres, reportes, push |
| Autenticación | Sesiones con cookie `HttpOnly` (o JWT corto con refresh) más **argon2** | Sin dependencias externas, apto para on-premise |
| Proxy / TLS | **Caddy** o **Traefik** | Certificados automáticos, un solo punto de entrada |
| Observabilidad | **Pino**, **OpenTelemetry**, **Prometheus + Grafana** | Todo autoalojable |
| Pruebas | **Vitest** (unitarias e integración), **Playwright** (extremo a extremo), **Testcontainers** (Postgres real) | Cada prueba cita su `RN-xx` o `RNF-xx` |
| Monorepo | **pnpm workspaces + Turborepo** | Código compartido y compilación incremental |

## 3. Estructura del repositorio

```
carrousel/
├─ apps/
│  ├─ api/            # NestJS: API REST, SSE, workers
│  └─ web/            # React: panel admin + PWA del especialista
├─ packages/
│  ├─ dominio/        # Reglas puras: jornadas, horas, geocerca, estados (sin I/O)
│  ├─ esquemas/       # Zod: DTOs y contratos compartidos
│  └─ db/             # Drizzle, migraciones SQL, políticas RLS, seeds
├─ deploy/
│  ├─ docker-compose.yml
│  └─ Caddyfile
└─ docs/              # Especificación funcional (README, 01..07)
```

**Regla de oro:** `packages/dominio` no importa nada de NestJS, Drizzle ni React. Ahí viven las reglas de negocio como funciones puras, fáciles de probar y de reutilizar en el cliente.

---

## 4. Principios transversales

### 4.1 Aislamiento por empresa (multi-tenant)

Una sola base de datos, con `empresa_id` en cada tabla y **Row-Level Security** como segunda barrera, para que un error en el código no filtre datos entre empresas.

```sql
ALTER TABLE jornada ENABLE ROW LEVEL SECURITY;
ALTER TABLE jornada FORCE ROW LEVEL SECURITY;

CREATE POLICY aislamiento_empresa ON jornada
  USING (empresa_id = current_setting('app.empresa_id', true)::uuid)
  WITH CHECK (empresa_id = current_setting('app.empresa_id', true)::uuid);
```

Cómo se aplica en el backend:

1. Un interceptor de NestJS abre una transacción por petición.
2. Ejecuta `SELECT set_config('app.empresa_id', $1, true)` con la empresa de la sesión (el `true` limita el valor a la transacción).
3. Todas las consultas de esa petición usan esa transacción.

Requisitos:
- La aplicación se conecta con un rol **que no sea dueño de las tablas ni superusuario**; si no, RLS no se aplica.
- Una prueba de integración por tabla verifica que, con otra empresa en `app.empresa_id`, no se lee ni se escribe nada.

### 4.2 Tiempo y zonas horarias

- Todo instante se guarda en `timestamptz` (UTC). Nunca se guardan horas locales como texto.
- Cada empresa y cada parque tienen una zona IANA (`America/Guatemala`).
- El "día" de una jornada se calcula en la zona del parque o la empresa, no en UTC. Ejemplo: `(entrada_at AT TIME ZONE zona)::date`.
- La hora oficial de un marcaje es la **del servidor**. La hora del dispositivo se guarda aparte como dato informativo (`reloj_dispositivo_at`).
- En el frontend, se muestra siempre con `Intl.DateTimeFormat` y la zona explícita. **[Confirmar]** qué zona manda cuando empresa y parque difieren.

### 4.3 Permisos por subárbol

Toda lectura o escritura administrativa pasa por dos filtros:

1. **Rol** (admin o especialista): decide qué acciones existen.
2. **Alcance** (subárbol del administrador): decide sobre qué personas y centros se aplican.

El alcance se calcula con `ltree` (sección 5.3) y se inyecta como condición SQL, no como filtro posterior en memoria.

### 4.4 Auditoría

Tabla `evento_auditoria` de solo inserción (sin `UPDATE` ni `DELETE`, reforzado con permisos del rol): quién, qué, sobre qué entidad, antes y después (JSONB), instante y IP. Se escribe en la misma transacción que el cambio, así que o están ambos o ninguno.

### 4.5 Errores y validación

- Zod valida todo lo que entra por la API (`ZodValidationPipe`).
- Los errores de regla de negocio son excepciones tipadas con el código `RN-xx` en el cuerpo de la respuesta (`{ "codigo": "RN-12", "mensaje": "..." }`), de modo que las pruebas y el frontend puedan reaccionar a la regla concreta.

---

## 5. Implementación por función

### 5.1 Empresas y alta de clientes

**Qué hace:** crea la empresa (raíz de todos sus datos) y su primer administrador.

- Tabla `empresa(id, nombre, zona_horaria, creada_at, …)`.
- Operación de alta ejecutada por un rol interno de plataforma, fuera del alcance de RLS (conexión distinta, solo para ese caso).
- Al crear la empresa, el mismo proceso crea el centro de costo raíz y el primer admin.

### 5.2 Autenticación y sesiones

**Qué hace:** inicio y cierre de sesión, recuperación de acceso.

- `POST /auth/login`: verifica con argon2, crea sesión (cookie `HttpOnly`, `Secure`, `SameSite=Lax`).
- Limitación de intentos por usuario e IP (`@nestjs/throttler` con Redis).
- La sesión guarda `usuario_id`, `empresa_id` y rol; el interceptor de la sección 4.1 usa estos datos.
- Cierre de sesión revoca la sesión en base de datos o Redis.
- **[Confirmar]** política de contraseñas, bloqueo y recuperación (RNF de seguridad).

### 5.3 Centros de costo (CECO) y subárbol

**Qué hace:** árbol de centros; cada centro puede tener jefe; el alcance de un admin es su subárbol.

Modelo:

```sql
CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE centro_costo (
  id          uuid PRIMARY KEY,
  empresa_id  uuid NOT NULL REFERENCES empresa(id),
  padre_id    uuid REFERENCES centro_costo(id),
  nombre      text NOT NULL,
  ruta        ltree NOT NULL,          -- p. ej. 'raiz.operaciones.norte'
  jefe_id     uuid REFERENCES usuario(id)
);
CREATE INDEX ON centro_costo USING gist (ruta);
```

Consultas clave:

```sql
-- Subárbol de un centro (él mismo + descendientes)
SELECT * FROM centro_costo WHERE ruta <@ (SELECT ruta FROM centro_costo WHERE id = $1);

-- Jefe responsable: el del centro, o el del ancestro más cercano que tenga
SELECT a.jefe_id
FROM centro_costo c
JOIN centro_costo a ON a.ruta @> c.ruta AND a.jefe_id IS NOT NULL
WHERE c.id = $1
ORDER BY nlevel(a.ruta) DESC
LIMIT 1;
```

Reglas de implementación:
- Mover un centro actualiza la `ruta` de todo su subárbol en una sola transacción.
- Se impide crear ciclos (un centro no puede moverse dentro de su propio subárbol).
- La ruta se calcula en el servicio, nunca la envía el cliente.

### 5.4 Personas (especialistas y administradores)

**Qué hace:** alta, edición y baja de personas, asignadas a un centro de costo.

- Tabla `usuario(id, empresa_id, ceco_id, rol, puesto, activo, …)`. El **puesto** es texto informativo; **no** interviene en ningún permiso.
- Un admin solo ve y edita personas cuyo `ceco_id` esté en su subárbol:

```sql
WHERE u.ceco_id IN (
  SELECT id FROM centro_costo WHERE ruta <@ $ruta_del_admin
)
```

- Baja lógica (`activo = false`), nunca borrado físico si hay jornadas asociadas. **[Confirmar]**.

### 5.5 Roles y permisos

**Qué hace:** decide quién puede ver y hacer qué (documento 03).

- Guard `@Roles('admin')` verifica el rol.
- Guard de alcance (`AlcanceSubarbolGuard`) resuelve el centro o la persona objetivo de la petición y verifica que esté en el subárbol del admin. Si no, responde 404 (no 403, para no revelar existencia).
- Un especialista solo accede a sus propios datos: el filtro `usuario_id = sesion.usuario_id` se aplica en el servicio.
- Matriz de permisos escrita como datos (objeto `permisos[rol][accion]`) en `packages/dominio`, con una prueba que recorre toda la matriz.

### 5.6 Parques / lugares y geocerca

**Qué hace:** sitios físicos con coordenadas y radio; la geocerca valida dónde se puede marcar.

```sql
CREATE TABLE parque (
  id          uuid PRIMARY KEY,
  empresa_id  uuid NOT NULL,
  nombre      text NOT NULL,
  ubicacion   geography(Point, 4326) NOT NULL,
  radio_m     integer NOT NULL CHECK (radio_m > 0),
  zona_horaria text NOT NULL
);
CREATE INDEX ON parque USING gist (ubicacion);
```

Verificación de geocerca (el servidor decide, nunca el cliente):

```sql
SELECT ST_DWithin(
  p.ubicacion,
  ST_SetSRID(ST_MakePoint($lng, $lat), 4326)::geography,
  p.radio_m
) AS dentro,
ST_Distance(p.ubicacion, ST_SetSRID(ST_MakePoint($lng, $lat), 4326)::geography) AS distancia_m
FROM parque p WHERE p.id = $parque_id;
```

- Validación de coordenadas: latitud entre -90 y 90, longitud entre -180 y 180.
- **[Confirmar]** cómo entra la **precisión GPS** en la regla (por ejemplo, rechazar si la precisión supera un umbral, o considerar dentro si `distancia - precisión <= radio`). Esta regla debe vivir como función pura en `packages/dominio` con pruebas de casos límite.

### 5.7 Marcaje de entrada y salida (PWA)

**Qué hace:** el especialista registra el inicio y el fin de su jornada con su posición.

**Cliente (PWA):**
1. Pide ubicación con `navigator.geolocation.getCurrentPosition` (alta precisión, tiempo de espera acotado).
2. Obtiene `latitude`, `longitude`, `accuracy`.
3. Envía `POST /marcajes` con `{ tipo, lat, lng, precision_m, parque_id, reloj_dispositivo_at, id_cliente }`.
4. Si no hay red, guarda el marcaje en IndexedDB y lo reintenta con Background Sync (o al abrir la app). El `id_cliente` (UUID generado en el dispositivo) hace la operación **idempotente**.

**Servidor:**
1. Verifica sesión y que el parque pertenezca a la empresa.
2. Asigna la hora del servidor como `instante`.
3. Evalúa la geocerca (sección 5.6).
4. En una transacción, crea el marcaje y crea o cierra la jornada (sección 5.8).
5. Publica un evento en tiempo real (sección 5.12).

Garantías:
- `UNIQUE (empresa_id, id_cliente)` evita duplicados por reintentos.
- **[Confirmar]** qué pasa con un marcaje fuera de la geocerca (¿se rechaza o se acepta y genera incidencia?) y cuánto retraso se tolera en marcajes enviados desde la cola offline.

### 5.8 Jornadas

**Qué hace:** representa el tramo entre una entrada y una salida.

```sql
CREATE TABLE jornada (
  id          uuid PRIMARY KEY,
  empresa_id  uuid NOT NULL,
  usuario_id  uuid NOT NULL,
  parque_id   uuid NOT NULL,
  entrada_at  timestamptz NOT NULL,
  salida_at   timestamptz,
  CHECK (salida_at IS NULL OR salida_at > entrada_at)
);

-- Una sola jornada abierta por persona
CREATE UNIQUE INDEX jornada_abierta_unica
  ON jornada (usuario_id) WHERE salida_at IS NULL;

-- Sin solapamiento de jornadas de la misma persona
ALTER TABLE jornada ADD CONSTRAINT sin_solape
  EXCLUDE USING gist (
    usuario_id WITH =,
    tstzrange(entrada_at, COALESCE(salida_at, 'infinity')) WITH &&
  );
```

(El `EXCLUDE` requiere la extensión `btree_gist`.)

- Las invariantes se garantizan **en la base de datos**, no solo en el código. **[Confirmar]** el listado exacto en el documento 05.
- El cálculo de horas trabajadas es una función pura en `packages/dominio`, probada con casos de cambio de día y de zona horaria.

### 5.9 Incidencias automáticas

**Qué hace:** detecta anomalías (llegada tarde, salida temprana, etc.) sin intervención humana.

- Tabla `incidencia(id, jornada_id, tipo, detectada_at, detalle JSONB)` con `UNIQUE (jornada_id, tipo)` para no duplicar.
- Dos disparadores:
  1. **Al marcar:** el servicio de marcaje invoca la detección sobre la jornada y guarda las incidencias dentro de la misma transacción.
  2. **Job periódico (BullMQ, repetible):** revisa jornadas abiertas que debieron cerrar y casos como "no marcó salida".
- Las reglas (horario esperado, tolerancias) son funciones puras en `packages/dominio`: `detectarIncidencias(jornada, horario, ahora) → Incidencia[]`.
- **[Confirmar]** catálogo completo de tipos de incidencia, horarios y tolerancias (documento 05).

### 5.10 Ajustes de jornada

**Qué hace:** un admin corrige los tiempos de una jornada, con motivo obligatorio.

- `POST /jornadas/:id/ajustes` con `{ entrada_at?, salida_at?, motivo }`.
- Zod exige `motivo` no vacío (mínimo de longitud **[Confirmar]**).
- En una transacción: guarda el ajuste (`ajuste(id, jornada_id, admin_id, antes JSONB, despues JSONB, motivo, creado_at)`), actualiza la jornada y registra auditoría.
- El ajuste **nunca borra** los tiempos originales: se conservan en `antes`.
- El guard de alcance verifica que la jornada pertenezca a una persona del subárbol del admin.
- Tras el ajuste se vuelve a evaluar la detección de incidencias.

### 5.11 Solicitudes de horas extras

**Qué hace:** el especialista solicita horas extras; el admin responsable las aprueba o rechaza.

Estados: `pendiente`, `aprobada`, `rechazada` (y los que defina el documento 05). Una solicitud es **viva** si está `pendiente` o `aprobada`.

Implementación:
- Tabla `solicitud_hora_extra(id, empresa_id, usuario_id, desde, hasta, motivo, estado, resuelta_por, resuelta_at, …)`.
- Máquina de estados como función pura en `packages/dominio` (`transicion(estado, accion) → estado | error`), con prueba exhaustiva de transiciones válidas e inválidas.
- Restricción para impedir solicitudes vivas solapadas de la misma persona, si la regla lo exige:

```sql
ALTER TABLE solicitud_hora_extra ADD CONSTRAINT sin_solape_vivas
  EXCLUDE USING gist (
    usuario_id WITH =,
    tstzrange(desde, hasta) WITH &&
  ) WHERE (estado IN ('pendiente', 'aprobada'));
```

- Quién resuelve: el **jefe efectivo** del centro de la persona (consulta de la sección 5.3). Un admin solo puede resolver solicitudes de su subárbol. **[Confirmar]** si un admin puede resolver solicitudes de sus propios subordinados o solo del jefe efectivo.
- La resolución usa bloqueo optimista (`UPDATE ... WHERE estado = 'pendiente'` y comprobar filas afectadas), así dos admins no resuelven la misma solicitud a la vez.
- Notificación al especialista al resolver (secciones 5.12 y 5.13).

### 5.12 Tiempo real

**Qué hace:** refresca listas de solicitudes, incidencias y jornadas sin recargar.

- Backend publica en Redis (`PUBLISH empresa:{id}:alcance:{ceco_ruta}`) tras confirmar la transacción (no antes).
- Un endpoint **SSE** (`GET /eventos`) mantiene la conexión; cada cliente se suscribe solo a su empresa y a los eventos que su alcance le permite ver.
- En el frontend, un hook invalida las consultas de TanStack Query al recibir un evento.
- Reconexión automática con `Last-Event-ID` para no perder eventos cortos.
- Si más adelante se necesita comunicación bidireccional, se cambia a WebSocket sin tocar el resto.

### 5.13 Notificaciones push

**Qué hace:** avisa al especialista y al admin aunque la app esté cerrada.

- Web Push (VAPID) con la librería `web-push`.
- La suscripción del dispositivo se guarda en `suscripcion_push(usuario_id, endpoint, claves, …)`.
- Un job de BullMQ envía las notificaciones, con reintentos y eliminación de suscripciones caducadas (HTTP 404 o 410).
- En iPhone, funciona solo si la PWA está instalada en la pantalla de inicio.

### 5.14 Reportes y exportación

**Qué hace:** horas por persona, por centro (con subárbol), incidencias, horas extras.

- Consultas SQL agregadas (`GROUP BY` sobre `ceco` y fechas en zona local), con filtros por rango y alcance.
- Exportación a CSV y XLSX en un job de BullMQ para volúmenes grandes; el resultado se deja disponible para descarga con enlace firmado y caducidad.
- **[Confirmar]** formatos y reportes exactos (documento 04).

### 5.15 Migración de datos existentes

**Qué hace:** pasa los datos del sistema actual al nuevo sin perder reglas (documento 07).

- Scripts de importación en TypeScript, idempotentes (se pueden repetir sin duplicar), con un registro de lo importado.
- Orden: empresas, centros de costo (calculando `ruta`), personas, parques, jornadas, ajustes, solicitudes, incidencias.
- Informe de conciliación: conteos y sumas de horas del sistema viejo frente al nuevo, por empresa.
- Ensayo completo en un entorno de pruebas antes de la migración real.

---

## 6. Despliegue on-premise

`deploy/docker-compose.yml` con estos servicios:

| Servicio | Imagen | Notas |
|---|---|---|
| `proxy` | Caddy o Traefik | TLS, compresión, único puerto expuesto |
| `api` | Imagen propia (Node LTS) | Sin estado; escalable a varias réplicas |
| `worker` | Misma imagen, otro comando | Ejecuta BullMQ |
| `web` | Archivos estáticos servidos por el proxy | Incluye service worker de la PWA |
| `db` | `postgis/postgis` | Volumen persistente, respaldos diarios |
| `redis` | `redis:7` | Colas y pub/sub |
| `metrics` | Prometheus + Grafana | Opcional al inicio |

Operación:
- Variables y secretos fuera del repositorio (archivo `.env` protegido o Docker secrets).
- Respaldo con `pg_dump` o WAL archiving, con prueba de restauración periódica.
- Migraciones de base de datos aplicadas en el arranque del despliegue, antes de levantar la nueva versión de `api`.
- Para escalar: más réplicas de `api` y `worker`, réplica de lectura de Postgres, y a futuro Kubernetes con los mismos contenedores.

## 7. Estrategia de pruebas

| Nivel | Qué prueba | Herramienta |
|---|---|---|
| Unitarias | Reglas puras: horas, geocerca, incidencias, estados | Vitest |
| Integración | RLS por tabla, restricciones de base de datos, guards de alcance | Vitest + Testcontainers |
| Contrato | Los esquemas Zod coinciden entre API y web | Vitest |
| Extremo a extremo | Marcar, solicitar, aprobar, ajustar | Playwright (con geolocalización simulada) |
| Carga | Marcajes concurrentes en horas pico | k6 |

Convención: el nombre de cada prueba incluye el identificador de la regla, por ejemplo `it('RN-07: no permite dos jornadas abiertas', …)`.

## 8. Orden de construcción sugerido

1. Monorepo, base de datos, migraciones, RLS y pruebas de aislamiento.
2. Autenticación, sesiones y guards de rol y alcance.
3. Centros de costo con `ltree` y personas.
4. Parques y geocerca.
5. Marcaje y jornadas (núcleo del producto), con PWA básica.
6. Incidencias automáticas y ajustes.
7. Solicitudes de horas extras y flujo de aprobación.
8. Tiempo real y notificaciones push.
9. Reportes y exportaciones.
10. Migración de datos, ensayo y puesta en producción.

## 9. Puntos pendientes de confirmar con la especificación completa

- Reglas exactas de la geocerca y el uso de la precisión GPS.
- Tratamiento de marcajes fuera de la geocerca y de marcajes diferidos (offline).
- Catálogo de incidencias, horarios esperados y tolerancias.
- Restricciones de solapamiento y de solicitudes vivas.
- Quién resuelve cada solicitud cuando hay varios administradores en la cadena.
- Política de contraseñas, bloqueo de cuentas y retención de datos.
- Requisitos de rendimiento y disponibilidad (documento 06).
- Plan de migración y ventana de corte (documento 07).
