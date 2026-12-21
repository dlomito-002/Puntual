# 06 — Requisitos no funcionales

Propiedades que el nuevo sistema debe garantizar, sea cual sea la tecnología. Cada una incluye cómo verificarla.

## Seguridad y autorización

**RNF-01 · El servidor es la única fuente de verdad.**
Toda regla de [05](05-reglas-de-negocio.md) y de [03](03-roles-y-permisos.md) se aplica en el servidor, lo más cerca posible de los datos. Un cliente modificado o una llamada directa a la API no puede saltársela.
*Verificación:* pruebas que atacan cada regla sin pasar por la app.

**RNF-02 · Aislamiento entre empresas.**
- Las relaciones incluyen la empresa, de modo que no se puede enlazar una fila con otra de una empresa distinta, aunque escriba un proceso privilegiado.
- Si no se puede determinar la empresa, el acceso se deniega.

*Verificación:* pruebas entre empresas distintas para cada entidad de negocio.

**RNF-03 · Autorización que no queda obsoleta.**
Cada petición cruza la sesión con el perfil vigente (RP-03).
*Verificación:* degradar o desactivar a un admin hace que la siguiente petición con su sesión antigua falle.

**RNF-04 · Cerrado por defecto.**
Ningún rol tiene permisos implícitos. Los permisos se conceden por recurso y por campo cuando hace falta. Por ejemplo, el empleado puede insertar su solicitud, pero no escribir el campo `revisado_por`.

**RNF-05 · Las vistas y los reportes heredan los permisos.**
Las vistas derivadas y las exportaciones aplican las mismas reglas de visibilidad que sus tablas de origen, sin lógica de permisos duplicada.

**RNF-06 · Los secretos fuera del cliente.**
Las credenciales con privilegios elevados solo viven en el servidor. La app no contiene secretos, usuarios ni datos de ejemplo.

**RNF-07 · Procesos del servidor robustos.**
Validan la entrada, normalizan los datos, acotan los tiempos de espera de las llamadas externas, devuelven errores sin detalles internos y, si fallan a medias, deshacen o limpian solo lo que crearon. Cuando no saben si algo se aplicó, no afirman haberlo revertido.

**RNF-08 · Autenticación.**
Correo y contraseña, OAuth de Google con un flujo seguro para apps móviles (PKCE) y recuperación de contraseña por correo. Los datos de autorización (rol, empresa, centro) se guardan en un lugar que **solo el servidor** puede escribir, nunca en metadatos editables por el usuario.

## Integridad y trazabilidad

**RNF-09 · Historial inmutable.** Ajustes e incidencias son de solo inserción. Nunca se borran personas, jornadas ni solicitudes con historial (las referencias impiden el borrado).

**RNF-10 · Auditoría.** Toda entidad registra cuándo se creó, cuándo se modificó y quién la modificó.

**RNF-11 · Coherencia de estados.** Las transiciones inválidas, los solapes y el doble respaldo de una misma jornada se rechazan con un **error claro y distinguible**, para que la app muestre un mensaje útil.

**RNF-12 · Cambios de esquema versionados.** Cada cambio de esquema es un script versionado y reproducible. No se edita nada a mano en producción.

## Antifraude geográfico

**RNF-13:**
- La posición se obtiene del GPS del dispositivo, no la introduce la persona.
- El mapa no permite elegir la ubicación.
- El servidor decide si el marcaje está dentro de la geocerca.
- Se guarda la precisión.

*Verificación:* una salida con coordenadas fuera del radio queda marcada como fuera y no puede respaldar horas extras.

## Tiempo real

**RNF-14:** los cambios en solicitudes, jornadas, altas, personas y parques llegan a los clientes interesados sin recargar, en unos pocos segundos, y respetando los permisos de lectura (RP-05).

## Tiempo y zonas horarias

**RNF-15:**
- Instantes guardados con zona horaria.
- Cálculos en la zona horaria IANA de la empresa.
- Soporte de turnos nocturnos y cambios de horario de verano.

## Configuración dinámica

**RNF-16:** toda la estructura de la empresa se administra como datos: centros, parques, CECO por lugar, jefes, puestos, horarios, zona horaria y umbral de GPS. Añadir una empresa o reorganizar un árbol no requiere cambiar código.

## Plataformas y experiencia

**RNF-17:**
- App móvil Android, distribuible como instalable directo. La web es opcional, con el mismo código o paridad funcional.
- Interfaz adaptable (ver [04 §D](04-funcionalidades.md#d-interfaz-y-navegación)).
- Tema claro y oscuro.
- Textos en español.

**RNF-18:** se piden los permisos de ubicación en el momento de marcar, y su ausencia se gestiona con mensajes claros.

## Arquitectura del cliente

**RNF-19:**
- Separación en capas: dominio, datos y presentación.
- El dominio no depende de la infraestructura.
- Una prueba automática falla si una capa importa otra que no le corresponde.

**RNF-20:** los cálculos de negocio del cliente (horas por periodo, sugerencias de horas extra, CSV) viven en el dominio y se prueban sin interfaz.

## Calidad y verificación

**RNF-21:** la cobertura de pruebas es de al menos el 80 % y hay pruebas de los tres niveles:
- unitarias: dominio y procesos del servidor;
- integración: reglas y permisos contra un backend real;
- extremo a extremo: los flujos críticos (marcar, solicitar, aprobar, alta).

**RNF-22:** una prueba de contrato compara los campos que usan los clientes con el esquema real del backend.

**RNF-23:** la integración continua ejecuta en cada cambio el análisis estático, las pruebas de la app, el arnés de reglas, las pruebas de los procesos del servidor y las de las herramientas. Tras desplegar, se ejecuta el verificador del entorno.
