# 04 — Funcionalidades

Casos de uso agrupados por módulo. Cada uno incluye **criterios de aceptación (CA)** que el nuevo sistema debe pasar.

La app **no trae usuarios, sesiones ni datos de ejemplo**. Siempre arranca en el inicio de sesión.

---

## A. Acceso y cuenta

### A1. Iniciar sesión
- Con correo y contraseña, o con **Google** (OAuth con retorno a la app).
- CA: credenciales inválidas muestran un error legible, sin revelar si el correo existe.

### A2. Crear cuenta
- Correo, contraseña y nombre. La cuenta queda **sin perfil** hasta completar el alta (A4) o recibir una invitación.

### A3. Recuperar y cambiar contraseña
- Recuperar: envío de un enlace por correo y pantalla para fijar la nueva contraseña.
- Cambiar: desde el perfil, con la sesión iniciada.

### A4. Solicitar alta con código de empresa
- La persona escribe el **código de empresa**, su nombre y su puesto: `Especialista` u `Otro` con texto libre.
- Ve su solicitud **pendiente** con el puesto que declaró.
- Si la rechazan, ve el **motivo** y puede volver a enviarla.
- CA: cuando un admin aprueba el alta, la app **refresca la sesión** y entra directo con el perfil cargado. El rol resultante siempre es `empleado`.

### A5. Enrutado inicial
Al abrir la app, el sistema decide adónde enviar a la persona:
- sin sesión → login;
- sesión sin perfil → solicitud de alta (A4);
- perfil inactivo o empresa inactiva → acceso bloqueado con un mensaje;
- perfil activo → inicio, con el menú según su rol.

### A6. Perfil
- Ver los datos de la cuenta, cambiar la contraseña y cerrar sesión.
- Elegir el **tema**: claro, oscuro o automático. También hay un atajo para alternar claro y oscuro.

---

## B. Empleado

### B1. Dashboard
- Horas trabajadas **hoy, en la semana y en el mes**, calculadas en la zona horaria de la empresa.
- Jornada en curso, si la hay, con el tiempo transcurrido.
- Últimos marcajes.
- **Horario de hoy:** entrada, salida y tolerancias, o "sin horario".
- **Horas extra detectadas** (ver B4).
- CA: se actualiza solo cuando cambian las jornadas o las solicitudes, sin recargar.

### B2. Marcar entrada y salida
- Mapa **solo informativo**: muestra la posición y la geocerca, pero no permite arrastrar ni hacer zoom para elegir la ubicación.
- Se obtiene la posición del GPS del dispositivo, junto con su precisión.
- **Entrada:** se elige uno de los parques activos de su alcance.
- **Salida:** cierra la jornada abierta.
- La app puede avisar antes de enviar si la persona parece estar fuera de la geocerca, pero **quien decide es el servidor**.
- CA:
  - no se puede abrir una segunda jornada mientras haya una abierta;
  - si el parque se desactiva durante el turno, se puede cerrar igual, pero ya no aparece para nuevas entradas;
  - si el admin mueve o agranda el parque durante el turno, el cierre se valida también contra la geocerca guardada al entrar;
  - una jornada olvidada durante días se puede cerrar y no deja a la persona bloqueada;
  - sin permiso de ubicación, o sin GPS, se muestra un mensaje claro y no se marca.

### B3. Solicitar horas extras
- Formulario: **lugar** primero, luego un **centro de costo habilitado para ese lugar**, el rango de inicio a fin y una justificación de 10 a 2000 caracteres.
- Nace en estado `pendiente`.
- CA:
  - un rango que se solapa con otra solicitud viva propia se rechaza con un mensaje claro;
  - un rango de más de 24 h o con el fin antes del inicio se rechaza.

### B4. Horas extra detectadas
- El sistema revisa las jornadas propias de los **últimos 14 días** y busca las que tengan:
  - la salida marcada dentro de la geocerca,
  - **15 minutos o más** trabajados después de la salida programada,
  - ninguna solicitud viva ligada.
- Cada caso aparece como una tarjeta en el dashboard con un botón que abre el formulario de B3 **ya relleno**: la jornada ligada, el lugar, el inicio (salida real menos los minutos extra, nunca antes de la entrada) y el fin (la salida real).
- CA:
  - después de enviar la solicitud, la jornada deja de aparecer;
  - si la solicitud se rechaza o se cancela, la jornada vuelve a aparecer;
  - si la persona edita el rango, debe seguir dentro de la jornada o el servidor lo rechaza.

### B5. Mis solicitudes
- Lista con el estado, el rango, el lugar, el CECO y el comentario del admin.
- Botón **cancelar** solo mientras está pendiente. La solicitud cancelada se conserva en el historial.
- CA: el cambio de estado que hace el admin aparece **en tiempo real**.

### B6. Mi horario
- Vista de los 7 días de la semana con el turno, las tolerancias y un aviso de **turno nocturno** cuando la salida cae al día siguiente.

---

## C. Administrador

Incluye todo lo de la sección B, más lo siguiente. El alcance siempre es su subárbol.

### C1. Aprobaciones de horas extras
- Bandeja de solicitudes pendientes con el nombre del especialista, la justificación, el lugar, el CECO, el rango y la jornada que la respalda, si la hay.
- Aprobar o rechazar con un **comentario opcional**.
- CA:
  - no puede revisar sus propias solicitudes;
  - una solicitud cancelada desaparece de la bandeja y ya no se puede revisar;
  - el resultado le llega al especialista en tiempo real.

### C2. Altas pendientes
- Bandeja de solicitudes de alta con el puesto declarado.
- **Aprobar:** asignando un centro de costo de su subárbol y, opcionalmente, un puesto del catálogo. La cuenta entra siempre como `empleado` y conserva el puesto declarado.
- **Rechazar:** con un motivo obligatorio.

### C3. Invitar usuario
- Correo, nombre, rol (`empleado` o `admin`; `superadmin` solo si invita otro) y centro de costo de su subárbol. El selector se construye con el árbol dinámico de centros.
- El servidor crea la cuenta, envía el correo de invitación y asigna el rol y el alcance.
- CA:
  - se rechaza si el admin está inactivo, si su empresa está inactiva o si el centro elegido está fuera de su subárbol;
  - si falla a medias (la cuenta se crea pero falla el correo o la asignación), se limpia solo la cuenta huérfana recién creada, sin tocar otras;
  - el correo se normaliza (minúsculas y Unicode normalizado) y se rechazan los caracteres de control;
  - los errores del servidor se muestran de forma legible y no exponen detalles internos.

### C4. Equipo y cumplimiento
- Lista del equipo.
- Jornadas con su horario programado, los minutos de llegada tarde y salida temprana, los minutos extra y las incidencias.
- **Ajustar jornada:** nuevos tiempos de entrada y salida y un **motivo obligatorio**.
- Cada jornada permite ver su **historial de ajustes**: motivo, valores anterior y nuevo, autor y fecha.

### C5. Horarios del equipo
- Crear, editar y borrar el horario semanal por persona y día, con tolerancias de 0 a 240 minutos.

### C6. Parques y centros de costo por lugar
Solo la ve y la usa un `superadmin`.
- Lista de todos los parques de la empresa, con los desactivados aparte.
- **Crear o editar un parque:** código (único en la empresa), nombre, dirección opcional, ubicación y radio de la geocerca, y centro principal. La ubicación se escribe, se pega tal como la copia un mapa o se toma de la posición del dispositivo. Desde el propio parque, un croquis dibujado en la app (sin mapas de terceros) muestra la geocerca y la posición del dispositivo.
  - Mover o agrandar el parque no afecta a quien ya está dentro: la salida vale también con la geocerca de cuando entró (RN-14).
  - Al cambiar el centro principal, el anterior deja de estar habilitado sin borrarse (RN-06).
- **Desactivar:** deja de ofrecerse para entrar; quien esté dentro sale igual (RN-17). Un parque no se borra.
- Para cada parque: ver los CECO habilitados y **añadir**, **activar** o **desactivar** los adicionales. El principal no se toca desde aquí.
- La gente de un centro habilitado puede marcar en el parque e imputarle horas extras. Se entera al momento de que lo puede hacer o de que ya no.

### C7. Configuración de la empresa
Solo la ve y la cambia un `superadmin`.
- **Zona horaria:** una zona IANA, validada por el servidor.
- **Umbral de precisión GPS:** de 10 a 1000 m.

### C8. Reportes
- Horas extras de un **periodo**, que al abrirlo es el mes en curso. Cada solicitud cuenta entera en el día en que empieza, en la zona de la empresa.
- Filtro por estado, con los **totales de horas aprobadas y pendientes**, en total y por centro de costo. Los totales son siempre los del periodo, sea cual sea el estado elegido.
- **Exportación a CSV**, generada a partir del modelo de dominio y no de la interfaz. Lleva las solicitudes del estado elegido, o todas.

### C9. Personas
Solo la ve y la usa un `superadmin`.
- Lista de todas las personas de la empresa, con su rol y su centro, y las que están de baja aparte.
- **Cambiar el rol o el centro:** la persona tiene que volver a iniciar sesión. Lo que ya marcó o solicitó no cambia.
- **Dar de baja:** pierde el acceso al momento y su historial se conserva (RN-09). Si tiene una jornada abierta, se avisa: ya no podrá marcar la salida y la cerrará un admin con un ajuste.
- **Reactivar:** vuelve con el rol y el centro que se elijan, y tiene que iniciar sesión de nuevo.
- CA: nadie cambia lo suyo, así que siempre queda al menos un super admin.

---

## D. Interfaz y navegación

- Diseño adaptable:
  - en pantallas anchas o web, navegación lateral, expandida a partir de ~1100 px;
  - en móvil, barra inferior.
- El menú muestra solo las secciones que corresponden al rol.
- Tema claro, oscuro o automático.
- Todos los textos de la interfaz están en español.

## E. Herramientas internas (para operar el sistema)

Conviene reconstruirlas también, aunque no forman parte de la app:

| Herramienta | Qué hace |
|---|---|
| **Importador de centros de costo** | Convierte un CSV con la jerarquía de CECO en una carga **idempotente**: ejecutarlo dos veces no duplica nada. Lo ejecuta quien opera el servidor. Crea los centros nuevos, renombra y mueve los que ya existen y no borra ninguno. Antes de guardar, una simulación enseña los cambios. |
| **Consola de pruebas** | Interfaz mínima, independiente de la app, para ejecutar consultas y acciones contra la API con distintas identidades. No guarda credenciales. Es un comando de terminal: se entra con varias personas a la vez, pidiendo la contraseña cada vez, y al terminar se cierran sus sesiones. |
| **Verificador del entorno desplegado** | Comprobación previa de que el backend en producción tiene el esquema, los permisos y las funciones que se esperan. Se lanza tras cada despliegue, con el usuario de la API, y solo lee. También puede revisar la app publicada desde fuera. |
| **Arnés de validación de reglas** | Batería de pruebas que ataca cada regla de negocio y cada permiso directamente contra el backend, sin pasar por la app. |
