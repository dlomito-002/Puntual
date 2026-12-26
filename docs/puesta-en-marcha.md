# Puesta en marcha en otra computadora

De cero a la app funcionando en el navegador y en un emulador de Android, con datos de ejemplo. Sirve igual para una persona que para un agente (Claude Code): los pasos van en orden y cada uno dice cómo saber que salió bien.

Los comandos son los mismos en Mac, Linux y Windows (en PowerShell); donde cambian, están los dos.

## 1. Qué instalar

| Programa | Para qué | Comprobar |
|---|---|---|
| Git | Descargar el proyecto | `git --version` |
| Node 24 o posterior | API y web | `node -v` |
| pnpm 10 | Dependencias | `pnpm -v` |
| Docker Desktop, **abierto** | Postgres y correo de pruebas | `docker info` |
| Android Studio (solo para el paso 5) | Compilar la app y el emulador | — |

Los puertos 3000, 5173, 5432, 1025 y 8025 tienen que estar libres.

## 2. Descargar y configurar

```sh
git clone <dirección del repositorio> carrousel
cd carrousel
pnpm install
cp .env.example .env
```

El `.env` sirve tal cual para desarrollo. Git lo ignora: no lo subas ni lo envíes por chat.

## 3. Preparar la base de datos

```sh
pnpm db:up
pnpm db:demo
```

- `db:up` espera a que la base esté lista. La primera vez descarga las imágenes.
- `db:demo` aplica las migraciones y crea el usuario con el que se conecta la API y una empresa de ejemplo. Se puede repetir: si la empresa ya existe, no la cambia.

Código de empresa: `DEMO`. Contraseña de las tres cuentas: `carrousel-demo-2026`.

| Correo | Quién es |
|---|---|
| `super@demo.test` | Sofía, super admin |
| `admin@demo.test` | Andrés, admin de Jardines |
| `empleado@demo.test` | Elena, empleada. Ayer llegó tarde y le quedaron 2 h 30 min extra por solicitar |

## 4. Arrancar

```sh
pnpm dev
```

Arranca la API y la web, y se queda en marcha hasta que pulses Control+C. **Para comprobarlo**, `curl http://localhost:5173/api/salud` responde `{"ok":true,…}`.

- App: <http://localhost:5173>. Usa esa dirección aunque la terminal enseñe `127.0.0.1`: con la otra, la API rechaza las acciones.
- Correos que envía la app (ninguno sale a internet): <http://localhost:8025>

Con esto ya se puede probar todo en el navegador. Lo que sigue es solo para la app Android.

## 5. App Android en un emulador

**Crear el emulador**, una sola vez: en Android Studio, **Device Manager → Create Virtual Device**, un Pixel con una imagen de **Android 15 (API 35) o posterior** de tipo «Google APIs» o «Google Play». La app necesita WebView 123, y la imagen de Android 14 puede traer la 113: con ella solo se ve una página que pide actualizarlo.

Con el emulador abierto y `pnpm dev` en marcha, abre otra terminal en la carpeta del proyecto. En Mac:

```sh
export PATH="$HOME/Library/Android/sdk/platform-tools:$PATH"
export URL_APP=http://localhost:5173
```

En Windows (PowerShell):

```powershell
$env:Path = "$env:LOCALAPPDATA\Android\Sdk\platform-tools;$env:Path"
$env:URL_APP = "http://localhost:5173"
```

Y en los dos:

```sh
adb shell "dumpsys webviewupdate | grep Current"   # 123 o más
pnpm apk
adb reverse tcp:5173 tcp:5173
adb install -r apps/movil/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.carrousel.app/.MainActivity
```

- La primera compilación tarda varios minutos: descarga Gradle.
- **`adb reverse` se pierde al reiniciar el emulador.** Repítelo si la app dice que no hay conexión.
- La APK abre la web: los cambios en `apps/web` se ven sin reinstalarla. Solo hay que compilarla otra vez si cambia `apps/movil`.
- Para ver el código Android, abre la carpeta `apps/movil/android` en Android Studio después de ejecutar `pnpm apk` una vez.

Android puede abrir en Chrome los enlaces de los correos, porque en local no hay forma de demostrar que la web y la app son del mismo dueño. Para abrir uno en la app: `adb shell am start -a android.intent.action.VIEW -d "'<enlace>'" -p com.carrousel.app`.

## 6. Entrar con Google (opcional)

Sin esto funciona todo lo demás. Hace falta un cliente OAuth de tipo **Aplicación web** en <https://console.cloud.google.com> (Google Auth Platform → Clientes), que sirve para la web y para la app:

- URI de redireccionamiento autorizado: `http://localhost:5173/api/auth/google/retorno`.
- En **Público**, añade como usuarios de prueba las cuentas con las que vas a entrar.

Rellena `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GOOGLE_URL_RETORNO` en `.env` (las tres o ninguna) y reinicia `pnpm dev`. Para reutilizar las de otra computadora, pásalas con un gestor de contraseñas.

## 7. Recorrido de prueba

Ten a Elena en el emulador y a un admin en el navegador, para ver cómo los cambios llegan solos.

1. **Marcar dentro.** En el emulador, **⋯ → Location**: latitud `14.6425`, longitud `-90.5133`. Como Elena, marca la entrada y después la salida.
2. **Marcar fuera.** Con latitud `14.70` y longitud `-90.60`, la acepta y la señala.
3. **Horas extras.** Elena solicita las de ayer desde **Inicio**; Andrés las aprueba en **Equipo → Aprobar horas extras**.
4. **Control del admin.** En **Equipo**: **Cumplimiento** (y ajustar la jornada), **Horarios** y **Reporte de horas extras** (y su CSV).
5. **Alta.** En una ventana de incógnito, crea una cuenta, confirma el correo desde <http://localhost:8025> y pide el alta con `DEMO`. Sofía la aprueba en **Equipo → Altas**.
6. **Invitación.** Sofía invita a alguien en **Equipo → Invitar**; abre el enlace en otra ventana de incógnito.
7. **Super admin.** Sofía cambia **Parques**, **Personas** y **Configuración de la empresa**.
8. **Contraseña.** Cierra la sesión y usa **¿Olvidaste tu contraseña?**.
9. **Teléfono.** Tema oscuro, girar, botón atrás y, tras `adb reverse --remove-all`, la página sin conexión.

## El día a día

```sh
pnpm db:up   # con Docker abierto
pnpm dev
```

Al traer cambios de `main`: `pnpm install` y `pnpm db:demo`, que aplica las migraciones nuevas sin tocar tus datos. `pnpm db:down` apaga la base sin borrar los datos.

## Si algo falla

| Lo que ves | Qué hacer |
|---|---|
| `password authentication failed for user "carrousel_api"` o la API no llega a la base | Ejecuta `pnpm db:demo`. Si ya lo hiciste, el usuario existía con otra contraseña: ponla en `DATABASE_URL` de `.env` |
| `ECONNREFUSED 127.0.0.1:5432` | Docker está cerrado o falta `pnpm db:up` |
| `port is already allocated` o `Port 5173 is already in use` | Otro programa usa ese puerto: ciérralo, o cambia los de la API y la web como dice el [README](../README.md#comandos) |
| La web abre pero toda acción falla | `ORIGENES_PERMITIDOS` y `URL_APP` deben ser la dirección exacta del navegador: `http://localhost:5173`, no `127.0.0.1` |
| La app pide actualizar WebView | El emulador es de un Android anterior: crea otro (paso 5) |
| La app dice que no hay conexión | Repite `adb reverse` y comprueba que `pnpm dev` sigue en marcha |
| Google responde `redirect_uri_mismatch` | La dirección de la consola y `GOOGLE_URL_RETORNO` no son idénticas |
