# Especificación funcional de Carrousel

Estos documentos describen **qué hace Carrousel y qué debe garantizar**, independientemente de la tecnología. Están pensados para **reconstruir el producto desde cero en otro stack** sin perder ninguna regla que hoy cumple el sistema.

> No mencionan lenguajes, frameworks, proveedores ni estructura de carpetas. Si una regla depende de una tecnología concreta, se describe la **propiedad** que debe cumplirse, no el mecanismo.

## Cómo leerlos

| # | Documento | Responde |
|---|---|---|
| 01 | [Visión y alcance](01-vision-y-problema.md) | ¿Qué problema resuelve y para quién? ¿Qué queda fuera? |
| 02 | [Modelo de dominio](02-modelo-de-dominio.md) | ¿Qué entidades existen, qué datos guardan y cómo se relacionan? |
| 03 | [Roles y permisos](03-roles-y-permisos.md) | ¿Quién puede ver y hacer qué? |
| 04 | [Funcionalidades](04-funcionalidades.md) | ¿Qué pantallas y casos de uso hay, con sus criterios de aceptación? |
| 05 | [Reglas de negocio](05-reglas-de-negocio.md) | ¿Qué invariantes debe cumplir el sistema siempre? |
| 06 | [Requisitos no funcionales](06-requisitos-no-funcionales.md) | Seguridad, integridad, tiempo real, zonas horarias, calidad. |
| 07 | [Plan de reconstrucción](07-plan-de-reconstruccion.md) | ¿En qué orden construirlo y cómo migrar los datos existentes? |

Las reglas llevan un identificador (`RN-xx`, `RNF-xx`) para que cada prueba del nuevo sistema pueda citar la regla que verifica.

## Glosario

| Término | Significado |
|---|---|
| **Empresa** | Cliente que usa Carrousel. Es la raíz de todos sus datos, que están aislados de las demás empresas. |
| **Centro de costo (CECO)** | Unidad organizativa a la que se imputan horas. Forman un árbol. |
| **Subárbol** | Un centro de costo más todos sus descendientes. Define el alcance de un administrador. |
| **Jefe de centro** | Administrador responsable de un centro. Si un centro no tiene, la responsabilidad sube al ancestro más cercano que sí tenga. |
| **Parque / lugar** | Sitio físico de trabajo con coordenadas y un radio. |
| **Geocerca** | Círculo definido por las coordenadas y el radio de un parque. |
| **Jornada** | Tramo de trabajo entre un marcaje de entrada y uno de salida. |
| **Marcaje** | Registro de la entrada o la salida, con la posición GPS y su precisión. |
| **Especialista / empleado** | Persona que marca su jornada y solicita horas extras. |
| **Administrador (admin)** | Gestiona a las personas de su subárbol y aprueba o rechaza sus solicitudes. |
| **Puesto** | Cargo declarado de la persona (por ejemplo, "Especialista"). Es informativo: no da permisos. |
| **Solicitud viva** | Solicitud de horas extras en estado `pendiente` o `aprobada`. |
| **Incidencia** | Anomalía detectada automáticamente en una jornada: llegada tarde, salida temprana, etc. |
| **Ajuste** | Corrección administrativa de los tiempos de una jornada, con motivo obligatorio. |
