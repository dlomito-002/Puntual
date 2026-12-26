# Carrousel: guía para agentes

Control de asistencia con geocerca y horas extras, SaaS multiempresa. Lee esto antes de tocar código.

## Fuentes de verdad
1. `docs/01..07`: especificación funcional. Manda sobre todo lo demás.
2. Bloque "Decisiones confirmadas" al inicio de `docs/carrousel-stack-e-implementacion.md`. El resto de ese documento es orientativo y en parte obsoleto.
3. `docs/07-plan-de-reconstruccion.md`: fases y criterios de aceptación.

Si algo de dominio no está claro, pregunta al usuario. No inventes reglas.

## Idioma
Todo en español: identificadores, mensajes de error, nombres de pruebas, commits y PRs. Los términos técnicos inevitables (`guard`, `token`, `trigger`) se quedan en inglés.

## Comandos
Para levantar el proyecto en una computadora nueva, sigue `docs/puesta-en-marcha.md`. En el día a día: `pnpm db:up` y `pnpm dev`, que arranca la API (lee `.env`) y la web.

`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:coverage` (umbral del 80 %), `pnpm e2e` (Playwright; la primera vez, `pnpm --filter @carrousel/e2e exec playwright install chromium`). `URL_APP=https://… pnpm apk` compila la APK de pruebas; con `--firmada`, la de repartir (README). `pnpm db:up` levanta Postgres de desarrollo. Para migrar: `DATABASE_URL=postgres://carrousel:carrousel_dev@127.0.0.1:5432/carrousel pnpm db:migrate`. Las pruebas usan Testcontainers (requieren Docker) y no necesitan `db:up`.

## Estructura
- `packages/dominio`: reglas puras, sin I/O. El lint prohíbe importar cualquier cosa que no sea relativa (RNF-19).
- `packages/db`: migraciones SQL, RLS y arnés de pruebas (`@carrousel/db/pruebas`).
- `packages/esquemas`: contrato entre la API y la web (respuestas en Zod, códigos de error y límites compartidos).
- `apps/api`: NestJS 12 (ESM) + Fastify.
- `apps/web`: React 19 + Vite + TanStack Query + React Router.
- `apps/movil`: la APK (Capacitor). Abre la web publicada; casi todo se cambia en `apps/web`.
- `apps/herramientas`: comandos para quien opera el servidor (docs/04, E). No forman parte de la app.

## Modelo de seguridad (no romper)
- **RN-01:** toda relación entre entidades lleva una FK compuesta `(empresa_id, x_id) → (empresa_id, id)`.
- **RLS:** ENABLE + FORCE en toda tabla de negocio. La API se conecta con un rol de login miembro de `carrousel_app`, que es NOLOGIN, no es dueño de nada y no tiene BYPASSRLS.
- **Contexto por transacción:** la API solo fija `set_config('app.usuario_id', $1, true)`. Empresa, rol, centro y alcance los derivan funciones SECURITY DEFINER (`app_contexto()`, `app_centro_en_subarbol`, `app_parque_en_alcance`, …) a partir del perfil vigente.
- **Escrituras:** hoy `carrousel_app` solo tiene SELECT. Cada escritura nueva se concede explícitamente y con política RLS, o va por una función SECURITY DEFINER con `SET search_path = public, pg_temp` y `REVOKE … FROM PUBLIC`.
- **Triggers que reparan datos:** son SECURITY DEFINER (por ejemplo RN-05 y RN-06), para no depender del RLS de quien escribe.
- **Marcas internas (RN-21):** `pg_trigger_depth() > 1`, es decir, que la escritura venga de otro trigger. El cliente no puede fijarla.
- **Alcance:**
  - Un admin ve su subárbol.
  - Un super admin ve toda su empresa (5e).
  - Un empleado ve los parques donde su CECO está habilitado (como principal o como adicional activo) y nada más de su subárbol.

### Frontera de confianza y autenticación
- **El rol de la API es de confianza.** Quien ejecute SQL como `carrousel_app` puede fijar `app.usuario_id` a cualquier identidad, crear sesiones (`app_sesion_crear`) y leer hashes de contraseña. Las contraseñas se verifican en la API (argon2id); la base de datos solo acepta hashes `$argon2id$`. Ningún repositorio construye SQL concatenando texto.
- **Un correo no verificado nunca enlaza identidades.** Cualquiera puede registrar una cuenta con un correo ajeno (A2). Las invitaciones (C3), Google (2c) y la recuperación (2b) no deben dar un perfil ni vincular una cuenta existente solo porque el correo coincida, sin una prueba de posesión del correo.
- **Defensas de `/auth`:**
  - Límite por IP y ruta registrada.
  - Límite de fallos por cuenta (en memoria, por proceso).
  - `trustProxy` solo por número exacto de saltos.
  - Solo cuerpos JSON.
  - Cabecera `Origin` contrastada con `ORIGENES_PERMITIDOS` en las escrituras.
  - Cookie HttpOnly y SameSite=Lax, con prefijo `__Host-` salvo en desarrollo sin TLS (`nombreCookie`).
- **Recuperación (A3):**
  - `POST /auth/recuperacion` responde 202 sin consultar nada. La búsqueda de la cuenta y el envío van en segundo plano (`Cartero`, con un máximo de envíos en curso), así que ni la respuesta ni su duración revelan si el correo existe.
  - Como mucho 3 enlaces por correo cada 15 minutos. Pedir otro no anula los anteriores (un tercero podría anular el de la víctima); se conservan los 3 más recientes y gastar uno gasta todos.
  - El token va en el fragmento del enlace (`#token=`) y la base de datos solo guarda su SHA-256. La pantalla web que lo reciba debe borrarlo de la URL (`history.replaceState`), servir `Referrer-Policy: no-referrer` y no cargar scripts de terceros.
  - Consumirlo cierra todas las sesiones de la cuenta, avisa por correo del cambio y fija `cuenta.email_verificado_en`. Esa es la prueba de posesión del correo que exigen 2c y 2d, y se anula si cambia el correo de la cuenta.
  - Los correos son de texto plano y no incluyen datos que haya escrito quien registró la cuenta.
  - SMTP fuera de la máquina local exige TLS (`smtps://` o STARTTLS obligatorio) y `URL_APP` exige https, salvo en local.
- **Sesión ligada a la credencial:** `app_sesion_crear` recibe el hash de contraseña que la API acaba de verificar, bloquea la fila de la cuenta y no crea la sesión si ese hash ya no es el vigente. Así un login en curso no sobrevive a un restablecimiento o cambio de contraseña simultáneo. `app_cambiar_mi_contrasena` exige lo mismo, y además que la sesión siga viva. Toda escritura que dependa de una credencial verificada en otra transacción debe hacer esta comprobación.
- **Google (A1, 2c):** `openid-client` con PKCE, `state` y `nonce`. Sin `GOOGLE_*` las rutas dan 404.
  - La identidad es el `sub` de Google (`identidad_google`); el correo solo sirve para encontrar la cuenta la primera vez.
  - Solo se enlaza a una cuenta existente si Google es la autoridad del correo (`googleEsAutoridadDelCorreo`: `@gmail.com` o Workspace). Con otros correos, la persona entra con contraseña.
  - Si la cuenta no tenía el correo verificado, pudo registrarla otra persona: pierde contraseña, nombre, sesiones, enlaces y códigos, y se avisa por correo.
  - Riesgo aceptado: quien se haga con un dominio caducado puede entrar en las cuentas de ese dominio, igual que con la recuperación por correo.
  - Web: `GET /auth/google` → Google → `GET /auth/google/retorno` → `URL_APP/` con la cookie, o `URL_APP/acceso#error=CODIGO`.
  - APK: Google no permite entrar en un webview. La app abre `/auth/google?destino=app&reto=<S256>` en el navegador del sistema, vuelve por `URL_APP/acceso/app#codigo=…` (2 minutos, un solo uso) y lo canjea en `POST /auth/google/canje` con su `verificador`.
- **Invitaciones (C3, 2d):** `invitacion` es solo una fila pendiente; la cuenta y el perfil se crean juntos al aceptar, así que un fallo nunca deja una cuenta huérfana.
  - Aceptar (`POST /auth/invitacion/aceptar`) prueba la posesión del correo, como la recuperación: si la cuenta no estaba verificada exige contraseña y expulsa a quien la registró antes. El enlace dura 3 días.
  - Al aceptar se vuelve a exigir que quien invitó sea admin activo, de una empresa activa y con ese centro en su subárbol (`admin_alcanza_centro`).
  - `POST /invitaciones` espera al correo (`Cartero.enviar`); si no sale, anula la invitación y responde `CORREO_NO_ENVIADO`.
  - La app no puede leer `invitacion.token_hash` (permisos por columna).
- **Altas con código de empresa (A4/C2, 2e):** `registro_pendiente` guarda la solicitud; el perfil nace al aprobarla, siempre como `empleado`.
  - Las rutas con `@AdmiteSinPerfil()` aceptan una sesión sin perfil y usan `@CuentaActual()`. Solo lo llevan `/auth/alta`, `/auth/correo` y `/avisos`.
  - Una pendiente por cuenta: enviar otra la sustituye (con otro id, para que nadie apruebe algo que cambió). Las rechazadas se conservan.
  - `app_alta_solicitar` exige que la sesión siga viva con la cuenta bloqueada. Al verificar o cambiar el correo de la cuenta se descarta lo no aprobado: pudo pedirlo quien la registró antes.
  - Al aprobar se completan las sesiones que no tenían perfil, así que la persona entra sin volver a iniciar sesión. `ResolutorSesion` mira dos veces antes de revocar una sesión obsoleta, por si la aprobación cae entre sus dos lecturas.
  - Solicitarla exige el correo confirmado (`alta_correo_verificado`).
- **Confirmar el correo (2f):** el registro envía un enlace (24 horas, un solo uso, como mucho 5 por cuenta y día) y `POST /auth/correo/enlace` envía otro.
  - `POST /auth/correo/confirmar` exige la sesión de la misma cuenta, nunca solo el token: si no, quien registra un correo ajeno se lo haría validar a su dueño al pulsar. La pantalla web debe conservar el token mientras la persona inicia sesión, mostrar el correo de la cuenta y confirmar con un clic, no sola al abrirse.
  - Cuenta como prueba de posesión del correo, igual que la recuperación, una invitación aceptada o Google como autoridad.
- **Rutas de admin:** `@AdminActual()` da el usuario (admin o super admin) o responde 403. La base de datos lo comprueba igualmente.
- **Orden de bloqueo:** las funciones que tocan una cuenta y lo que cuelga de ella bloquean primero la fila de `cuenta`.
- **Permiso vigente (6c):** los roles cambian desde la app mientras la gente trabaja. Toda escritura de un admin vuelve a comprobar su permiso con su fila de `perfil` ya bloqueada (`admin_fijar_perfil`, o `FOR NO KEY UPDATE` si además debe ir de una en una), nunca solo al entrar.

### Super admin (5e)
- «Es un admin» se pregunta siempre con `rol_es_admin(rol)` en la base de datos y `esAdmin(rol)` (`packages/esquemas`) en la API y la web. Nunca con `rol = 'admin'`: dejaría fuera al super admin.
- Su alcance es `rol_alcance(rol, ruta)`, que para él es la ruta vacía. **Esa ruta contiene también los centros de otras empresas**: toda comparación de rutas filtra además por `empresa_id`.
- Lo que solo hace él (configurar la empresa, invitar a otro, cambiar a las personas, gestionar los parques) lleva `app_es_superadmin()` o `admin_puede_invitar`, y `@SuperadminActual()` en la API. `GET /invitaciones` no enseña a un admin las de super admin.
- Una invitación de super admin vale mientras quien la envió lo siga siendo.
- El primer super admin de una empresa se da de alta por SQL, hasta la fase del dueño de la plataforma.

### Personas (6c)
- El rol, el centro y el acceso de una persona solo se cambian con `app_persona_cambiar` (`PATCH /personas/:id`), y solo puede un super admin. Lo que no se envía se queda como está.
- Nadie se cambia a sí mismo (RN-07). Con las dos filas de `perfil` bloqueadas y el permiso comprobado otra vez, una empresa no puede quedarse sin super admin, ni aunque dos se degraden a la vez. No hace falta contarlos.
- Las sesiones no se tocan al cambiar el rol o el centro, ni al dar de baja: `decidirAcceso` ya las rechaza y la persona ve por qué. Se borran al **reactivar** (`perfil_20_cerrar_sesiones`, lo haga quien lo haga), para que no vuelvan a valer las de antes.
- Orden de bloqueo: la fila de `cuenta` (solo al reactivar) y después las de `perfil` por `id`.
- El tema `personas` de los avisos lleva además el `centro`. Si la trasladan salen dos, uno por centro, para que también se entere quien la gestionaba antes. La propia persona lo recibe aunque esté de baja: así la app la lleva a su pantalla.
- Crear un perfil también avisa. En las pruebas de la API que escuchan avisos, los canales se abren con `abrirComo`, que espera a que lo anterior esté repartido.

### Parques (6d)
- Solo el super admin los crea y edita, y habilita sus centros de costo (C6): `app_parque_crear`, `app_parque_editar` y `app_parque_centro_cambiar` (`/empresa/parques`). Ningún admin, ni en su subárbol.
- En `app_parque_editar`, lo que no se envía se queda como está y una dirección vacía borra la que había. Un parque no se borra: se desactiva (RN-17).
- El principal se cambia desde el parque, y `parque_10_sincronizar_principal` desactiva el anterior sin borrarlo (RN-06). Desactivarlo desde C6 lo impide `parque_centro_principal_activo`.
- Orden de bloqueo: la fila de `perfil` de quien gestiona (`admin_fijar_perfil`), el parque (FOR NO KEY UPDATE) y después sus centros. Quien marca la entrada bloquea el parque (FOR SHARE), así que espera a un cambio en curso y usa el resultado.
- Una solicitud bloquea al revés: su centro y, por la clave foránea, el parque (FOR KEY SHARE). Por eso `app_parque_editar` solo escribe el principal si cambia (su sincronización bloquea los centros) y deja el código, que es clave única y toma FOR UPDATE, para el final.
- El tema `parques` de los avisos sale una vez por cada centro habilitado, y también por el que deja de estarlo, con ese `centro`. Lo reciben quienes trabajan en él o lo gestionan (`app_lectores_de_centro`), que incluye a todos los que pueden leer el parque.
- La ubicación se escribe, se pega como la copia un mapa (`leerCoordenadas`) o se toma del GPS al tocar el botón. Desde el parque se comprueba con el `Croquis`, nunca con un mapa de terceros. Tras cambiar el principal, la edición no se cierra, para poder volver a activar el anterior.

### Jornadas (3a)
- `jornada` solo se escribe con `app_jornada_entrar` y `app_jornada_salir`. El cliente envía la posición y, al entrar, el parque; la persona, la hora (`clock_timestamp()` tras el bloqueo) y la geocerca (`dentro_de_geocerca`, distancia esférica) los pone la base de datos.
- Un marcaje fuera de la geocerca se acepta y queda señalado. La salida vale con la geocerca actual o con la copiada al entrar (RN-14), sin mirar el alcance ni si el parque sigue activo (RN-17).
- Orden de bloqueo: primero la fila de `perfil` de quien marca, después `jornada` y `parque`.
- `app_personas_en_alcance()` es la regla de lectura «propio o subárbol». Úsala en las tablas que cuelgan de una persona como `empleado_id IN (SELECT app_personas_en_alcance())`: así se calcula una vez por consulta.
- Hay un tope de entradas por persona (en memoria); nunca se limita la salida.
- El nombre del parque de una jornada se lee con `app_jornada_parque(id)`: el parque puede haber salido del alcance.
- Las jornadas no se borran (RNF-09).
- Los totales de hoy, la semana (desde el lunes) y el mes los calcula `minutosPorPeriodo` en `packages/dominio`, en la zona de la empresa (RN-33). Solo suman jornadas cerradas, y un turno que cruza la medianoche se reparte entre sus dos días.

### Solicitudes de horas extras (4a)
- Las invariantes RN-22 a RN-29 están en restricciones y en el trigger `solicitud_validar`: valen aunque escriba el sistema. Quién puede pedir, cancelar o revisar lo deciden `app_solicitud_crear`, `app_solicitud_cancelar` y `app_solicitud_revisar`, el único camino de la app.
- El lugar debe ser del alcance de quien pide, o el de la jornada propia que la respalda (pudieron trasladarla después).
- El trigger solo vuelve a validar lo que cambia: deshabilitar el centro, ajustar la jornada o dar de baja al revisor no afecta a lo ya guardado (RN-26, RN-29).
- Hay un tope de solicitudes por persona (en memoria), solo contra abusos: no es una regla de negocio.
- Orden de bloqueo: la fila de `perfil` de quien actúa (`jornada_bloquear_persona`) y después la solicitud.
- Una jornada solo respalda una solicitud de su mismo lugar (RN-25, 4c).
- **Detectadas (6a):** qué jornadas se proponen y con qué rango lo decide `detectarHorasExtra`, en `packages/dominio` (RN-32); la API solo le pasa las jornadas y las solicitudes vivas. `GET /jornadas/detectadas` son las de la propia persona.
- Los centros para imputarlas salen de `GET /jornadas/:id/centros` (`app_jornada_centros`), no del parque: pudieron trasladar a la persona y el parque ya no estar en su alcance.
- Se solicitan en `/horas-extras/solicitar?jornada=…`. El formulario se queda con la jornada y la zona con las que se abrió, y usa `instanteEscrito`: una hora que coincide con un marcaje es el marcaje, con sus segundos. Si no, «08:00» empezaría antes que una entrada de las 08:00:20 y el servidor la rechazaría.
- `GET /yo` dice en `tieneRevisor` si hay otro admin que pueda revisar las horas extras de la persona (RN-28).
- Los nombres del lugar y del centro se leen con `app_solicitudes_lugar(ids)`, que calcula el alcance una vez para toda la lista.
- La bandeja (`GET /solicitudes/pendientes`) no incluye las del propio admin (RN-28): las revisa otro admin que lo tenga en su subárbol.

### Reporte de horas extras (6b)
- `GET /solicitudes/reporte?desde&hasta` devuelve todas las del periodo, sin totales. Los totales, el CSV y el mes en curso los calcula `packages/dominio/src/reportes` (RNF-20), y la web filtra por estado sin volver a preguntar.
- Nunca se recorta: si pasan de `REPORTE_MAXIMO` responde `REPORTE_DEMASIADO_GRANDE`. Unos totales incompletos parecerían buenos.
- Los minutos se truncan por solicitud y después se suman, para que el total cuadre con las filas del CSV.
- En el CSV, todo texto que haya escrito alguien pasa por `sinFormula`: una hoja de cálculo ejecuta lo que empieza por `=`, `+`, `-` o `@`.
- El nombre del revisor se lee con `app_solicitudes_revisor(ids)`: puede ser un admin de un centro superior, que la política de `perfil` oculta.
- La descarga usa un enlace `blob:`, que un WebView no guarda: en la APK lo hace el complemento `Archivos` (8c).

### Horarios (5a)
- `horario` tiene una fila por persona y día ISO (1 = lunes), con horas locales de la empresa. Salida menor que entrada = turno nocturno, que termina al día siguiente (`esNocturno`). El día de hoy se calcula con `diaSemana(instante, zona)`, de `packages/dominio`.
- Solo se escribe con `app_horario_guardar(persona, dias)`, que sustituye la semana entera: los días que no vienen se borran. No es historial. `PUT /equipo/:id/horario` hace lo mismo.
- Un admin puede cambiar el suyo: su centro está en su subárbol (doc 03).
- Orden de bloqueo: las filas de `perfil` de quien guarda y de la persona, por `id`. El permiso se comprueba antes y después de bloquear (`horario_exigir_alcance`).
- `GET /equipo` son las personas activas del subárbol, también el propio admin.
- La web envía la semana entera. Mientras se edita, los días sin tocar siguen lo último que dijo el servidor (`cambios` solo tiene los tocados), y ese horario no se guarda en caché: partir de una copia vieja desharía cambios de otro admin. Si dos guardan casi a la vez, gana el último.

### Incidencias y cumplimiento (5b)
- Al entrar, la jornada guarda las horas programadas (instantes), las tolerancias, la zona horaria y si el parque es de otro centro que la persona (`jornada_turno_programado`, RN-19). Cambiar después el horario, la zona horaria o el centro no altera lo ya marcado: no lo recalcules con los datos de hoy.
- `jornada_80_incidencias` las genera al cerrarse la jornada, cierre quien cierre (RN-18). `incidencia` es de solo inserción, también para el sistema (RNF-09).
- Los minutos de tarde o de salida temprana se cuentan desde la hora programada, sin descontar la tolerancia, y se truncan.
- `jornada_cumplimiento` es una vista con `security_invoker`: aplica el RLS de quien consulta (RNF-05). Las vistas nuevas, igual. Incluye los minutos extra (RN-31): solo los trabajados, nunca desde antes de entrar.
- `GET /equipo/jornadas` pagina por cursor: `siguiente` lleva la posición (entrada e id), no depende de que la jornada siga siendo visible. `revisar=true` deja las que tienen incidencias o marcajes fuera del parque.
- No hay tema de avisos propio: una incidencia o un ajuste solo nacen con un cambio de su jornada, que ya avisa.

### Ajustes de jornadas (5c)
- Solo se ajusta con `app_jornada_ajustar` (`POST /equipo/jornadas/:id/ajuste`). Una hora que no se envía se queda como está, con sus segundos.
- Cada ajuste es una versión de la jornada: `jornada.ajuste_id` es el vigente (NULL: las horas marcadas) e `incidencia.ajuste_id` dice de qué versión es cada una. **Al leer incidencias, filtra por la versión vigente** (`i.ajuste_id IS NOT DISTINCT FROM j.ajuste_id`) o usa `jornada_cumplimiento`.
- `ajuste_jornada` es de solo inserción, y cada fila apunta a la que reemplaza (`anterior_id`).
- Si la entrada vuelve al día en que se marcó, se recupera el horario guardado entonces (`*_programada_anterior` del primer ajuste). En otro día se usa el vigente. Qué día es se decide con `jornada.zona_horaria`, la de cuando se marcó, nunca con la de la empresa.
- Un ajuste corrige tiempos, no marcajes: las incidencias de parque y de GPS se copian de la versión anterior; las de horario se recalculan.
- `version` viaja de ida y vuelta: si la jornada se cerró o se ajustó mientras tanto, responde `JORNADA_CAMBIADA`.
- El cruce con otra jornada se comprueba solo aquí, nunca con una restricción: un marcaje no se puede bloquear por un ajuste.
- Orden de bloqueo: las filas de `perfil` por `id` y después la jornada. El permiso se comprueba antes y después de bloquear (`jornada_exigir_ajuste`).
- El historial (`GET /jornadas/:id/ajustes`) lo ve también la propia persona, con el nombre de quien ajustó.

### Configuración de la empresa (5d)
- Solo se cambia con `app_empresa_configurar` (`PATCH /empresa`), y solo puede un super admin. Lo que no se envía se queda como está.
- **La zona horaria la tienen que admitir Postgres y `Intl`**: la API y la web calculan con `Intl`, y con una zona que no conozca fallan todas las fechas. `esZonaHoraria` comprueba la segunda; la restricción de la tabla, la primera.
- Cambiarla no altera lo ya marcado (RN-19), pero sí las horas que se ven y los totales (RN-33). Por eso el tema `empresa` de los avisos le llega a toda la empresa, con `persona` a NULL.
- Un formulario que muestra un instante ya guardado para corregirlo fija la zona al abrirse (`AjustarJornada`): si cambiara a mitad, lo escrito pasaría a ser otra hora. Lo que se escribe desde cero (`Solicitar`) se lee en la zona vigente, que es como se verá después.

### Avisos en tiempo real (4b)
- Un trigger (`<tabla>_90_avisar`) hace `pg_notify('carrousel_cambios', …)` con el tema, la persona y la empresa; la API lo escucha por una conexión propia (`EscuchaCambios`) y avisa por `GET /avisos` (SSE). No hay Redis ni cola.
- **Un aviso nunca lleva datos**, solo `{ tema, propio }`: la web vuelve a pedir lo que muestra y la lectura pasa por RLS como siempre. `todo` significa que pudieron perderse avisos.
- RP-05: en cada cambio se pregunta a la base de datos quién puede leerlo con su perfil de ese momento (`app_lectores_de_persona`, la inversa de `app_personas_en_alcance`, `app_lectores_de_alta` y `app_lectores_de_empresa`). Si cambias una regla de lectura, cambia también la suya; las pruebas las comparan.
- Una tabla nueva que se vea en pantalla necesita su trigger, su tema en `esquemaAviso` y sus claves en `useAvisos`.
- La app vuelve a pedir lo que muestra cada vez que el canal se abre: lo que cambió antes no se le avisó.
- El servidor da un pulso cada 25 s y en él corta los canales de las sesiones cerradas (RNF-03).

### Herramientas (7)
- Son comandos de terminal para quien opera el servidor, no pantallas de la app. Cada uno exporta `ejecutar(argumentos, entorno, escribir)`, que devuelve el código de salida, para probarlo sin lanzar procesos.
- **Importador de CECO (7a, `pnpm importar-centros`):**
  - Se conecta con el usuario de las migraciones: el RLS está forzado también para el dueño de las tablas, y se niega con un usuario que no lo salte.
  - Crea, renombra y mueve por código (sin distinguir mayúsculas) y nunca borra: un centro puede tener personas e historial, y no tiene estado «inactivo».
  - `planificar` valida el árbol que quedaría entero, con los centros que no vienen en el archivo, y ordena los pasos por nivel: así un padre está en su sitio antes de colgarle un hijo y ningún movimiento pasa por un ciclo.
  - Todo va en una transacción. Sin `--aplicar` la ensaya entera y la deshace. Dos cargas de la misma empresa van de una en una (`pg_advisory_xact_lock`).
- **Verificador del entorno (7b, `pnpm verificar-entorno`):**
  - Se conecta con la `DATABASE_URL` de la API y solo lee el catálogo de Postgres (`leerCatalogo`), que no necesita permisos: así comprueba de paso ese usuario.
  - Compara con `packages/db/esquema-esperado.json`, la foto de lo que dejan las migraciones. Cualquier diferencia es un fallo (RNF-12), salvo las extensiones de más.
  - De los tipos, dominios, agregados… solo comprueba que están (clase `otros`). Si una migración empieza a usarlos, dales su propia consulta en `packages/db/src/catalogo.ts`.
  - `esquema-restaurado.json` son las definiciones que cambian de texto al restaurar una copia con `pg_dump`, y también valen. **Si aparece una nueva, comprueba que hace lo mismo:** al restaurar, `IS DISTINCT FROM` sobre un `citext` pasa a distinguir mayúsculas. En `cuenta.email` da igual porque siempre está en minúsculas; en otra columna, compara con `lower(…::text)`.
  - `--url` revisa la app publicada desde fuera. Si cambia lo que el proxy debe hacer (README), cambia también `web.ts`.
- **Consola de pruebas (7c, `pnpm consola --url …`):**
  - Habla con `<url>/api` como un servidor, sin cabecera `Origin`. Guarda las cookies de cada identidad solo en memoria (`galletas.ts`).
  - **Al salir cierra todas las sesiones en el servidor, salga como salga:** `fin`, Control+D, Control+C (aunque no se esté preguntando nada: corta la petición en curso con `Entrada.interrupcion`), SIGTERM, SIGHUP o un error inesperado (`conversar`). Las peticiones de cerrar sesión no se pueden interrumpir.
  - La contraseña solo se pide con `entrar`, en una interfaz de readline aparte, con la pantalla muda y sin historial (`entrada.ts`). Las órdenes que mencionan una contraseña tampoco quedan en el historial. Sin terminal no arranca.
  - `POST /auth/login` no se puede enviar como petición suelta: se mira la dirección ya resuelta, para que `/auth/./login` o `/%61uth/login` no lo esquiven. Tampoco se envía una ruta que al resolverse salga de `/api` (`..`, `%2e%2e`).
  - No sigue redirecciones, que llevarían la cookie a otra dirección, ni lee el canal de avisos. Lee como mucho 5 MB por respuesta, y todo lo que viene del servidor pasa por `limpiar` antes de llegar a la pantalla: un servidor podría borrarla o pintar otra cosa con secuencias de escape.
- **Datos de ejemplo (`pnpm db:demo`):**
  - Aplica las migraciones pendientes y crea el usuario de la API y la empresa `DEMO`. Sus contraseñas están publicadas: se niega si la base no es de esta máquina, mirando a dónde se conectaría `pg` (`?host=` cambia el servidor).
  - Escribe con SQL directo, no con las funciones de la app. Si una migración cambia lo que se guarda al marcar, cambia también `sembrar.ts`.
  - Si cambian los pasos para arrancar, cambia `docs/puesta-en-marcha.md`.
- El tema `centros` de los avisos sale al crear, renombrar o mover un centro, para toda la empresa (`app_lectores_de_empresa`): mover uno cambia el alcance de toda su rama. Como `pg_notify` agrupa los iguales, una carga entera da un solo aviso.

### App Android (8, `apps/movil`)
- La APK carga `URL_APP` (`server.url`), no lleva la web dentro. Así la cookie, el `Origin` y la política de contenido son los de siempre: no abras CORS ni `SameSite` por ella.
- **La web se despliega sin reinstalar la APK**: puede encontrarse con una más antigua. Todo lo nativo se pide en `apps/web/src/datos/nativo.ts` y nunca puede ser imprescindible.
- **Enlaces (8b):** las direcciones que se abren desde fuera están en `ENLACES` (`packages/esquemas`), y las usan la API, la web, el verificador y el manifiesto de Android (una prueba los compara). El servidor sale de `URL_APP` al compilar.
  - Android los abre en la app solo si `/.well-known/assetlinks.json` lleva la firma de la APK (`HUELLAS_APK` al compilar la web). Si no, se abren en el navegador, como siempre: nada puede depender de que funcione.
  - `Enlaces` recibe direcciones de cualquier app: solo carga las del mismo origen, puerto incluido. Un enlace ya usado no se repite al volver desde «recientes» (`MainActivity`).
  - Entrar con Google: `src/datos/google-app.ts` guarda el verificador en `localStorage`, porque Android puede cerrar la app mientras tanto. Un código que llega sin un verificador guardado no se envía: podría ser de la cuenta de otra persona.
  - Riesgo aceptado: PKCE no protege de otra app instalada que empiece ella el acceso (`destino=app` con su propio reto) y reciba el código por declarar la misma dirección. En Android 12 o posterior la persona tendría que habilitarla a mano; en 8–11, elegirla en el selector, si la nuestra no está instalada y verificada. Por eso `HUELLAS_APK` va siempre en producción.
  - Si el navegador no salta solo a la app, `/acceso/app` ofrece un enlace `intent:` que nombra la app. Lo que se escribe en él se valida antes: un `;` cambiaría a qué app se abre.
- `allowNavigation` va vacío: cualquier otro sitio se abre en el navegador. Los complementos nativos los pueden usar la web publicada y `https://localhost`, donde solo hay páginas de `paginas/`. `CapacitorHttp` y `CapacitorCookies` van apagados: se saltarían la política de contenido.
- `Navegacion` ocupa el lugar del complemento `WebView` de Capacitor, que no se puede apagar, y no deja que un enlace abra otras apps salvo el navegador, el correo y el teléfono. Al actualizar Capacitor, comprueba que lo sigue sustituyendo.
- El GPS no usa complemento: Capacitor traduce `navigator.geolocation` al permiso de Android, que se pide al marcar (RNF-18).
- `paginas/sin-conexion.html` se sirve desde `https://localhost`: por eso lleva escrita la dirección de la app (`conDireccion`). Sale si no se llega al servidor o si responde un error, y también con un WebView anterior al 123, que no entiende `light-dark()`. Si la web pasa a usar algo más nuevo, sube `WEBVIEW_MINIMO`.
- `Fondo` pinta el fondo de las barras del teléfono según el tema de la app. `SystemBars` lo repinta con el del sistema al girar: por eso va después. Los colores de `res/values*/colors.xml` son los de `estilos.css`.
- **Guardar el CSV (8c):** `Archivos` abre la pantalla de Android para elegir dónde (`ACTION_CREATE_DOCUMENT`), sin pedir permisos. El contenido espera en un archivo privado y no en memoria: si Android cierra la app mientras se elige, se guarda igual al volver. Por lo mismo no lo guarda en el estado de la app, donde uno grande la cerraría. Si la copia falla, borra lo escrito: un reporte a medias parecería bueno. `loggingBehavior` va en `none` para que la APK de pruebas no escriba el CSV en el registro del teléfono.
- **Firma (8c):** la clave y su contraseña llegan por `FIRMA_*`, que `planDeCompilacion` comprueba antes de lanzar Gradle; nunca van en el repositorio ni en el CI, que usa una de usar y tirar. La APK firmada se reduce con R8: un complemento nuevo hay que probarlo también en ella, no solo en la de pruebas.
- `allowBackup` y `sin_copias.xml` dejan la cookie de sesión fuera de las copias de seguridad. La APK de pruebas admite http solo hacia el propio equipo (`src/debug`); la otra, nunca.
- `capacitor.config.json`, `web/`, `capacitor.settings.gradle` y `capacitor.build.gradle` los genera `pnpm apk`: no se editan ni se guardan.
- El Java no tiene pruebas automáticas: después de tocarlo, compruébalo en un emulador (marcar, atrás, sin conexión, girar, los dos temas, un enlace con la app abierta y cerrada, guardar el CSV). Para los enlaces, `adb shell pm set-app-links --package com.carrousel.app 1 <servidor>` y `pm set-app-links-user-selection --package com.carrousel.app --user 0 true <servidor>` hacen de verificación.

## Migraciones (`packages/db/migrations`)
- SQL plano de node-pg-migrate, con las secciones `-- Up Migration` y `-- Down Migration`. El nombre sigue el patrón `AAAAMMDDhhmmss_tema.sql`.
- **Nunca edites una migración ya publicada.** Cada cambio va en una migración nueva, y su Down debe restaurar el estado anterior exacto.
- Errores de regla: `RAISE EXCEPTION 'RN-xx: …' USING ERRCODE = 'check_violation', CONSTRAINT = '<nombre>'`.
- Los triggers se nombran `<tabla>_NN_<qué>`. El número ordena la ejecución; `00` es la auditoría.
- Verifica up → `down 1` → up contra la base de desarrollo antes de abrir el PR.
- Después de añadir una migración, actualiza la foto del esquema con `pnpm --filter @carrousel/db esquema:actualizar` y revisa su diff: enseña qué permisos y funciones cambian de verdad. Una prueba falla si no está al día.

## Pruebas
- TDD: primero la prueba en rojo y después la implementación. Cada regla se prueba **saltándose la app**, con SQL directo o como `carrousel_app`.
- Cada prueba cita su regla en el nombre: `it("RN-15: …")`.
- Ayudas en `packages/db/test/apoyo.ts`:
  - Creación de datos: `crearEmpresa`, `crearCentro`, `crearPerfil`, `crearParque`, `insertar`.
  - Ejecutar como un usuario: `comoUsuario`, que siempre hace ROLLBACK, e `idsVisibles`.
- El escenario multiempresa está en `test/seguridad/escenario.ts`. El CECO principal de un parque lo crea el sistema; no lo insertes a mano.
- Al endurecer una política, comprueba que relajarla rompe al menos una prueba (prueba de mutación manual).
- En la API, el arnés está en `apps/api/test/apoyo.ts` (`levantarApp`, `crearSesion`) y las peticiones se hacen con `app.inject`. Para probar correos, pasa un `transporteCorreo` propio a `levantarApp` y espera con `app.get(Cartero).vaciar()`.
- **Extremo a extremo (7d, `apps/e2e`):** solo los flujos críticos de RNF-21 (marcar, solicitar, aprobar, alta). Las reglas se prueban abajo, no aquí.
  - `arnes/preparar.ts` levanta en cada ejecución Postgres y Mailpit (Testcontainers), la API y la web compilada (`vite preview`, con su proxy), en puertos al azar. La API no hereda el entorno de quien lanza las pruebas. Siembra una empresa con raíz → rama y un parque de la rama.
  - Cada prueba crea sus personas con `crearPersona` (el admin en la raíz, el empleado en la rama) y abre a la otra persona con `otroTelefono`: así van en paralelo. Sin reintentos.
  - Se busca por rol y etiqueta, como en la web. Los correos se leen de Mailpit con `enlaceDelCorreo`. Para SMTP, `127.0.0.1` y nunca `localhost`: nodemailer no lo resuelve.
  - Lo que «cambia solo» se comprueba sin recargar: si se cortan los avisos (4b), esas pruebas deben fallar.
  - Las trazas y los registros llevan la contraseña de la ejecución y los enlaces de los correos, y el CI los publica si algo falla (el repositorio es público). Son datos de usar y tirar: nunca siembres aquí nada real.

## Convenciones de la API
- Inyecta siempre con `@Inject(Token)` explícito; no hay `emitDecoratorMetadata`.
- Respuestas: `{ ok: true, datos }` o `{ ok: false, error: { codigo, mensaje } }`. Lanza `ErrorApi(estado, CODIGOS_ERROR.X)`. Los errores 500 no muestran detalles.
- El guard de sesión es global y está cerrado por defecto. Las rutas públicas llevan `@Publica()`, y el usuario se obtiene con `@UsuarioActual()`.
- Los repositorios usan `BaseDatos.enTransaccion(usuarioId, fn)`; nunca abras consultas fuera de una transacción con contexto.
- Valida la entrada con Zod en el borde. La configuración se lee solo en `cargarConfiguracion`.

## Convenciones de la web
- Capas (RNF-19, las vigila el lint): `src/datos` habla con la API y no conoce React; `src/presentacion` nunca usa `fetch` ni Zod. Los cálculos van en `packages/dominio`.
- La web llama a la API en `/api` de su mismo origen (proxy). `pedir` valida cada respuesta y convierte cualquier fallo en `ErrorServidor`, cuyo mensaje se puede mostrar.
- **Contrato (RNF-22):** si la web usa un campo nuevo, añádelo a `packages/esquemas` y compruébalo en `apps/api/test/contrato.test.ts`.
- `App.tsx` decide la pantalla con `GET /auth/estado` (A5). Un error de sesión o de permisos en cualquier consulta vuelve a pedir ese estado.
- Al entrar o salir usa `useFijarEstado`: borra lo cargado para la persona anterior.
- Los tokens de los correos se leen del fragmento y se borran de la URL (`useTokenDelEnlace`). Solo el de confirmar el correo pasa por `sessionStorage`, porque hay que iniciar sesión antes.
- De la URL nunca se muestran textos, solo códigos conocidos (`#error=`).
- La política de contenido prohíbe scripts, estilos y recursos externos. Si hace falta uno, se decide antes de abrirla.
- Lo que la app pide al abrirse y al salir (`AUTH_SIN_LIMITE_ESTRICTO` en `crear-app.ts`) usa el límite general por IP: una cuadrilla comparte wifi.
- **Tiempo real (4b):** nada de `refetchInterval`. `useAvisos` escucha el canal mientras hay sesión y la app está a la vista, e invalida las consultas de cada tema. En las pruebas, el canal es `canalAbierto()` (`apps/web/test/canal-simulado.ts`).
- **Marcar (B2):** `useMarcar` pide la posición al tocar el botón, nunca antes, y sin usar una guardada. El aviso de «fuera» es orientativo (`distanciaMetros`, la misma fórmula que el servidor) y nunca impide marcar. La salida no depende de la lista de parques (RN-17).
- Lo que se marca se fija al tocar el botón y viaja con el intento: los datos de la pantalla pueden cambiar mientras el GPS busca. Si la persona sale de la pantalla antes de enviar, no se marca. Si se corta la red al enviar, la app comprueba si llegó antes de ofrecer otro marcaje.
- **Pantallas del admin (3e, `presentacion/admin`):** cuelgan de `/equipo` y solo se registran para quien es admin (la de configurar la empresa, solo para el super admin). El menú no pasa de cinco secciones, que es lo que cabe en un móvil: lo nuevo del admin va en `Equipo.tsx`. Las bandejas usan `useResolver`. Lo que cierra una pantalla al responder va en `mutate(datos, { onSuccess })`, no en las opciones de `useMutation`: esas se ejecutan aunque la persona ya esté en otra solicitud. Lo que borra algo usa `BotonConfirmar`.
- El croquis se dibuja en la app: un mapa con calles enviaría la ubicación a un tercero.
- Los filtros que deban seguir puestos al volver de otra pantalla van en la dirección (`useSearchParams`, con `replace`).
- Las horas y fechas se muestran, y se escriben, en la zona de la empresa, no en la del teléfono. Para pedirlas, `CampoFechaHora`; lo que da se convierte con `instanteDesdeLocal`, y lo que muestra con `localDesdeInstante`.
- `ConDatos` espera a varias consultas y ofrece reintentar las que fallen.
- Pruebas: `simularApi` y `abrir` en `apps/web/test/apoyo.tsx`; se busca por rol y etiqueta, como lo haría una persona.

## Git
- Una rama por fase o subfase (`fase-2a-…`). Los PRs van apilados: la base de cada uno es la rama anterior.
- Commits convencionales en español (`feat(db): …`), sin trailer `Co-Authored-By`.
- Haz commit o push solo cuando el usuario lo pida o lo haya aprobado para la fase.
