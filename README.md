# Carrousel

Control de asistencia con geocerca y aprobación de horas extras para personal de campo.

- Especificación funcional: [`docs/`](docs/README.md) (manda sobre cualquier otro documento).
- Stack y decisiones técnicas: [`docs/carrousel-stack-e-implementacion.md`](docs/carrousel-stack-e-implementacion.md).

**¿Primera vez en esta computadora?** Sigue [`docs/puesta-en-marcha.md`](docs/puesta-en-marcha.md): de cero a la app en el navegador y en un emulador, con datos de ejemplo.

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
| `pnpm e2e` | Pruebas de extremo a extremo en un navegador (ver [más abajo](#pruebas-de-extremo-a-extremo)) |
| `URL_APP=https://… pnpm apk` | Compila la APK de pruebas (ver [App Android](#app-android)) |
| `pnpm db:up` / `pnpm db:down` | Postgres local de desarrollo |
| `DATABASE_URL=… pnpm db:migrate` | Aplica las migraciones (ver `.env.example`) |
| `pnpm db:demo` | En la base local: aplica las migraciones y crea el usuario de la API y una empresa de ejemplo |
| `pnpm dev` | Levanta la API y la web a la vez, con la configuración de `.env` |
| `pnpm --filter @carrousel/api dev` | Levanta solo la API en modo desarrollo |
| `pnpm --filter @carrousel/web dev` | Levanta solo la web en http://localhost:5173, con la API detrás de `/api` |
| `pnpm build` | Compila la web en `apps/web/dist` |
| `DATABASE_URL=… pnpm importar-centros --empresa … --archivo …` | Carga los centros de costo de un CSV (ver [Herramientas](#herramientas)) |
| `DATABASE_URL=… pnpm verificar-entorno [--url https://…]` | Comprueba el entorno después de desplegar (ver [Herramientas](#verificar-el-entorno-desplegado)) |
| `pnpm consola --url https://…` | Envía peticiones a la API como varias personas a la vez (ver [Herramientas](#consola-de-pruebas)) |

Si los puertos 3000 o 5173 están ocupados, arranca la API con otro `PUERTO` y la web con `URL_API_LOCAL=http://127.0.0.1:3100 pnpm --filter @carrousel/web dev --port 5273`. Ajusta también `URL_APP` y `ORIGENES_PERMITIDOS`.

### Servir la web en producción

La web y la API van en el **mismo origen**, para que la cookie de sesión sea de primera parte. El proxy con TLS debe:

- servir `apps/web/dist` y devolver `index.html` en las rutas que no sean archivos;
- pasar `/api/*` a la API quitando el prefijo `/api`;
- pasar a la API la cabecera `Origin` tal como llega: con ella rechaza lo que se envía desde otros sitios;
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

### Verificar el entorno desplegado

Se lanza después de cada despliegue y de aplicar las migraciones (RNF-23):

```sh
DATABASE_URL=<la misma que usa la API> pnpm verificar-entorno [--url https://app.ejemplo.com]
```

- **Usuario de la API:** es miembro de `carrousel_app` y de nada más, no tiene privilegios de más (superusuario, `BYPASSRLS`…) y nadie más es miembro de ese rol. Las tablas y funciones son todas de un mismo dueño, el que aplica las migraciones, que sí debe saltarse el RLS (`SUPERUSER` o `BYPASSRLS`).
- **Esquema, permisos y funciones:** el esquema `public` coincide con lo que dejan las migraciones de esa versión del código. Dice qué falta, qué sobra y qué se cambió a mano. También da por buena una base restaurada con `pg_dump`.
- **App publicada** (con `--url`): la portada y las páginas a las que llevan los correos y Google se sirven con las cabeceras de arriba; `assetlinks.json`, si se publica, sirve para la APK; la API responde detrás de `/api`, pide sesión, acepta escrituras desde ese origen y las rechaza desde otro sitio.
- No cambia nada ni mira los datos. Termina con 0 si todo está bien, con 1 si hay algún problema y con 2 si está mal escrito.
- No comprueba lo que necesita una sesión o llega a otros servicios: el envío de correos, el acceso con Google y que el proxy no retenga `/api/avisos`.

### Consola de pruebas

Para probar permisos y reglas contra la API sin pasar por la app, con varias personas a la vez:

```sh
pnpm consola --url https://app.ejemplo.com    # en local, con la web en marcha: --url http://localhost:5173
```

```
carrousel> entrar ana ana@empresa.com
Contraseña de ana@empresa.com:
ana ha entrado (rol admin).
carrousel> entrar luis luis@empresa.com
Contraseña de luis@empresa.com:
luis ha entrado (rol empleado).
carrousel> como luis GET /solicitudes/pendientes
403 Forbidden
…
carrousel> como ana GET /equipo
200 OK
…
```

- `entrar <nombre> <correo>` pide la contraseña sin que se vea; `<nombre>` es como la llamas en la consola. `como <nombre> <MÉTODO> <ruta> [JSON]` envía una petición con su sesión, y sin `como` va sin sesión. También hay `quienes`, `salir <nombre>`, `ayuda` y `fin` (o Control+D).
- Las rutas son las de la API, sin `/api`. El cuerpo, si lo hay, es un JSON en la misma línea.
- No guarda nada en disco: las sesiones solo viven en memoria y al terminar las cierra en el servidor, también con Control+C (que además corta la petición en curso), al cerrar la terminal o si algo falla. Un segundo Control+C mata el proceso sin esperar.
- La contraseña no se escribe en la orden ni queda en el historial, y sin una terminal la consola no arranca. Las órdenes que llevan una contraseña escrita, como cambiarla, tampoco se recuerdan, pero quedan en la pantalla.
- Habla con la API como un servidor, sin cabecera `Origin`, así que no hay que añadir nada a `ORIGENES_PERMITIDOS`. No sigue redirecciones ni el canal de avisos, no lee más de 5 MB por respuesta y quita los caracteres de control de lo que enseña.
- Exige https salvo en la propia máquina. **Contra un servidor real, lo que envíes cambia sus datos de verdad**, y los inicios de sesión cuentan para los límites de intentos, como en la app.

## Pruebas de extremo a extremo

`pnpm e2e` compila la web y prueba en Chromium, con la pantalla de un móvil, los flujos críticos (RNF-21):

| Prueba | Qué hace |
|---|---|
| Marcar (`jornada.spec.ts`) | Entra dentro del parque y sale a un kilómetro: la app avisa, deja marcar y el servidor la señala fuera |
| Solicitar y aprobar (`horas-extras.spec.ts`) | Una persona pide horas extras para mañana, un admin las aprueba desde otro teléfono y ella lo ve sin recargar |
| Alta (`alta.spec.ts`) | Alguien crea su cuenta, confirma el correo con el enlace que recibe, pide el alta con el código de empresa y entra sola cuando un admin la aprueba |

- Cada ejecución levanta todo desde cero: Postgres con las migraciones y un Mailpit (con Testcontainers, así que hace falta Docker), la API y la web compilada detrás de su proxy. Los puertos se eligen al azar, así que no choca con lo que tengas en marcha.
- La primera vez hay que descargar el navegador: `pnpm --filter @carrousel/e2e exec playwright install chromium`.
- Cada prueba crea sus propias personas, así que van en paralelo. No se reintentan: una prueba que falla a veces es un fallo.
- El teléfono está en otra zona horaria que la empresa, para que se note si la app usa la del teléfono (RN-33).
- Lo que escriben la API y la web queda en `apps/e2e/registros/`. Si una prueba falla, su traza está en `apps/e2e/test-results/` (`pnpm --filter @carrousel/e2e exec playwright show-trace …`). En el CI se guardan las dos cosas.

## App Android

La APK (`apps/movil`, con Capacitor) abre la web publicada en `URL_APP` y le añade lo que un navegador no da. Las mejoras de la web llegan al desplegar, sin reinstalar; solo hace falta una APK nueva si cambia `apps/movil`.

```sh
URL_APP=https://app.ejemplo.com pnpm apk
```

- Hace falta un JDK 21 o posterior y el SDK de Android. En un Mac o en Windows, con Android Studio, se encuentran solos; si no, van en `JAVA_HOME` y `ANDROID_HOME`. La primera vez descarga Gradle y la plataforma de Android que le falte.
- Funciona desde Android 8, con «Android System WebView» 123 o posterior. Con uno más viejo la app pide actualizarlo.
- Sin conexión enseña una página propia con «Reintentar»: no se puede marcar, porque la hora la pone el servidor.
- Sin más opciones compila la APK de pruebas, firmada con la clave de depuración de cada equipo: **no es para repartir**.

### APK para repartir

Antes de la primera hay que fijar el dominio y el identificador (`ID_APP`, en `packages/esquemas/src/enlaces.ts` y `android/app/build.gradle`): al cambiarlo, Android la trata como otra app.

La clave de la firma se crea una sola vez, fuera del repositorio, con el `keytool` del JDK (en un Mac con Android Studio, `/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/keytool`):

```sh
mkdir -m 700 ~/carrousel-firma   # que no la lea nadie más
keytool -genkeypair -keystore ~/carrousel-firma/carrousel.p12 -alias carrousel -keyalg RSA -keysize 4096 -validity 10000
```

**Guarda una copia del archivo y de su contraseña en otro sitio seguro.** Android solo actualiza una app con otra de la misma firma: sin esa clave, cada persona tendría que desinstalarla e instalar otra. Quien la tenga puede hacer pasar su app por esta.

Los datos de la firma van en un archivo junto a la clave, por ejemplo `~/carrousel-firma/firma.env`, para que la contraseña no quede en el historial de la terminal:

```sh
FIRMA_ALMACEN='/Users/…/carrousel-firma/carrousel.p12'   # la ruta completa
FIRMA_ALIAS='carrousel'
FIRMA_CLAVE='…'
```

```sh
(set -a; . ~/carrousel-firma/firma.env; URL_APP=https://app.ejemplo.com pnpm apk --firmada)
```

- Al terminar comprueba la firma y escribe la huella con la que se compila la web (`HUELLAS_APK`, en el apartado siguiente).
- En cada versión que se reparta, sube antes `versionCode` (y `versionName`, que es la que se ve) en `android/app/build.gradle`: Android no deja instalar encima una con un número menor.
- La de pruebas y la firmada llevan firmas distintas: para pasar de una a otra hay que desinstalar.
- El CI compila las dos en cada PR, la firmada con una clave de usar y tirar. No guarda ninguna.

### Enlaces de los correos y acceso con Google

Los enlaces de los correos se abren en la app, y entrar con Google pasa por el navegador del teléfono y vuelve a ella. Para que Android lo haga sin preguntar, la web tiene que publicar qué firma lleva la APK. Se indica al compilarla:

```sh
HUELLAS_APK=ab12… pnpm build   # la escribe `pnpm apk --firmada`; varias, separadas por comas
```

- Eso crea `apps/web/dist/.well-known/assetlinks.json`. El proxy debe servirlo en `/.well-known/assetlinks.json` como `application/json` y sin redirigir; algunos servidores ocultan lo que empieza por punto.
- **No publiques en producción la de la clave de depuración:** quien tuviera esa clave podría firmar una app que recibiera los enlaces.
- Android lo comprueba al instalar la app. `adb shell pm get-app-links com.carrousel.app` dice si lo aceptó (`verified`).
- Sin ese archivo todo sigue funcionando en el navegador: los correos se abren ahí y, al entrar con Google, la persona toca «Abrir Carrousel» para volver.
- El acceso con Google no necesita nada más que `GOOGLE_*`: usa el mismo cliente y la misma dirección de retorno que la web.

### Probarla

Para probarla en un emulador o un teléfono con USB contra la web local, la dirección tiene que ser `localhost`, porque fuera de https solo ahí hay ubicación:

```sh
URL_APP=http://localhost:5273 pnpm apk
adb reverse tcp:5273 tcp:5273
adb install -r apps/movil/android/app/build/outputs/apk/debug/app-debug.apk
```

## Estructura

```
apps/
  api/       API NestJS (Fastify): guard de sesión, envoltorio { ok, datos | error }
  web/       App React (Vite), instalable en el móvil
  movil/     App Android (Capacitor) que abre la web publicada
  herramientas/  Comandos para operar el sistema: importador de centros de costo, verificador del entorno y consola de pruebas
  e2e/       Pruebas de extremo a extremo (Playwright) de los flujos críticos
packages/
  esquemas/  Contrato entre la API y la web: respuestas (Zod) y códigos de error (RNF-22)
  dominio/   Reglas de negocio puras, sin I/O (RNF-19)
  db/        Migraciones SQL versionadas (RNF-12), RLS y arnés de pruebas (`@carrousel/db/pruebas`)
deploy/      docker-compose de desarrollo
docs/        Especificación funcional y plan
```

Las pruebas citan la regla que verifican en su nombre, p. ej. `it('RN-15: …')`.
