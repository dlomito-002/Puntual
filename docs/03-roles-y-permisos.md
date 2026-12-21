# 03 — Roles y permisos

## Roles

Solo existen tres roles. No se pueden crear otros sin cambiar esta especificación.

| Rol | Alcance |
|---|---|
| `empleado` | Sus propios datos. |
| `admin` | Sus propios datos y los de las personas cuyo centro de costo está en **su subárbol**. |
| `superadmin` | Todas las personas, centros y parques de **su empresa**, sea cual sea su propio centro. Nunca los de otra. |

Un `superadmin` puede todo lo que puede un `admin`, con toda su empresa como subárbol. Donde estas especificaciones dicen «admin», vale también para él. Solo él, además:

- cambia la configuración de la empresa;
- cambia el rol o el centro de las demás personas, y las da de baja o las reactiva. Nunca lo suyo (RN-07);
- invita a otro `superadmin`, y ve o anula esas invitaciones;
- crea y edita los parques (ubicación, geocerca, centro principal, activo) y decide qué centros de costo se habilitan en cada uno (C6).

Sigue sin poder revisar sus propias horas extras (RN-28). Un admin cuyo subárbol incluye el centro de un superadmin gestiona sus horarios, jornadas y solicitudes como los de cualquier otra persona de ese centro.

Además existe una **identidad de sistema**: procesos del servidor con privilegios elevados que se usan para invitar usuarios y para operaciones administrativas internas. **Nunca** se expone al cliente.

## Cómo se decide un permiso

Cada petición se evalúa con el **estado actual** de la persona, no con lo que diga su sesión:

1. La sesión identifica a la persona.
2. Se carga su perfil **vigente**: activo, con su rol, empresa y centro de costo actuales.
3. La empresa debe estar activa.
4. Si el rol, la empresa o el centro de la sesión **no coinciden** con el perfil vigente, se deniega. Así, un token antiguo no conserva privilegios después de una degradación o un traslado.
5. Ante cualquier duda (perfil ausente, empresa inactiva, datos incompletos), se **deniega**.

## Matriz de permisos

✅ = permitido · ❌ = denegado · "Subárbol" = solo dentro del alcance del admin (toda la empresa, si es `superadmin`) · "Propio" = solo registros de la propia persona.

| Recurso / acción | Empleado | Admin |
|---|---|---|
| **Empresa:** ver datos básicos | ✅ la suya | ✅ la suya |
| **Empresa:** cambiar zona horaria y umbral GPS | ❌ | Solo `superadmin` |
| **Centros de costo:** ver | ✅ los necesarios para operar | ✅ subárbol |
| **Centros de costo:** designar jefe | ❌ | Sistema o administración |
| **Parques:** ver | ✅ los de su alcance | ✅ subárbol |
| **Parques:** crear, editar, desactivar o reactivar | ❌ | Solo `superadmin` |
| **Parques:** habilitar o deshabilitar CECO adicionales | ❌ | Solo `superadmin` (el principal solo cambia desde el parque) |
| **Perfiles:** ver | Propio | ✅ subárbol |
| **Perfiles:** cambiar rol o centro, dar de baja o reactivar | ❌ nunca | Solo `superadmin`, y nunca los suyos. Un `admin` solo asigna rol y centro al invitar o aprobar un alta |
| **Perfiles:** cambiar de empresa | ❌ nunca | ❌ nunca (RN-10) |
| **Invitar usuario** (rol `empleado` o `admin`) | ❌ | ✅ a un centro de su subárbol |
| **Invitar usuario** (rol `superadmin`) | ❌ | Solo `superadmin` |
| **Registros pendientes:** crear | ✅ (cuenta nueva sin perfil, con código de empresa) | — |
| **Registros pendientes:** ver | Propio | ✅ los de su empresa que puede asignar |
| **Registros pendientes:** aprobar o rechazar | ❌ | ✅ asignando un centro de su subárbol |
| **Horarios:** ver | Propio | ✅ subárbol |
| **Horarios:** crear, editar o borrar | ❌ | ✅ subárbol |
| **Jornada:** marcar entrada o salida | Propio | Propio |
| **Jornadas:** ver | Propio | ✅ subárbol |
| **Jornada:** ajustar tiempos | ❌ | ✅ subárbol, con motivo |
| **Ajustes e incidencias:** ver | Propio | ✅ subárbol |
| **Ajustes e incidencias:** modificar o borrar | ❌ nunca | ❌ nunca |
| **Solicitud de horas extras:** crear | Propio | Propio |
| **Solicitud de horas extras:** cancelar | Propio, solo si está pendiente | Propio, solo si está pendiente |
| **Solicitudes:** ver | Propio | ✅ subárbol |
| **Solicitud:** aprobar o rechazar | ❌ | ✅ subárbol, nunca la propia |
| **Reportes y cumplimiento** | Propio (su dashboard) | ✅ subárbol |
| **Borrar cualquier entidad con historial** | ❌ | ❌ |

## Reglas transversales de autorización

- **RP-01:** el permiso por defecto es **ninguno**. Cada lectura o escritura se concede explícitamente por recurso, y cuando haga falta, también por campo.
- **RP-02:** una persona **inactiva** no puede escribir nada. Un admin inactivo pierde también la lectura del equipo de inmediato.
- **RP-03:** cambiar el rol, el centro o la empresa de un admin se aplica en la **siguiente petición**, sin esperar a que caduque la sesión.
- **RP-04:** el cliente nunca envía la empresa ni el empleado de un registro propio. El servidor los toma de la sesión validada.
- **RP-05:** los eventos en tiempo real solo llegan a quien puede leer el registro.
- **RP-06:** la identidad de sistema también respeta las invariantes de integridad: la firma del revisor, la misma empresa y la no eliminación del historial (ver [05](05-reglas-de-negocio.md)).
