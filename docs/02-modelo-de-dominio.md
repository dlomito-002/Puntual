# 02 — Modelo de dominio

Modelo **conceptual**. Los tipos son lógicos (texto, entero, instante, etc.), no los de una base de datos concreta. Todas las entidades llevan además estos campos de auditoría: `creado_en`, `actualizado_en` y `actualizado_por`.

> **Instante** significa una fecha y hora absoluta, con zona horaria. **Hora local** significa una hora del día sin fecha, interpretada en la zona horaria de la empresa.

## Diagrama de relaciones

```
Empresa 1─┬─* CentroCosto ─┐ (padre/hijo, árbol)
          │       │ 0..1 jefe ──► Perfil(admin)
          ├─* Parque ──* ParqueCentro *── CentroCosto
          ├─* Puesto
          ├─* Perfil ──1 CentroCosto
          │     ├─* Horario (uno por día de la semana)
          │     ├─* Jornada ──1 Parque
          │     │     ├─* Incidencia
          │     │     └─* AjusteJornada
          │     └─* SolicitudHorasExtras ──1 CentroCosto, 0..1 Parque, 0..1 Jornada
          └─* RegistroPendiente ──(al aprobarse)──► Perfil
```

**Todas** las relaciones entre entidades de negocio deben estar ligadas a la **misma empresa**. Es imposible enlazar una fila con otra de una empresa distinta (ver RNF-02).

---

## Empresa

| Campo | Tipo | Reglas |
|---|---|---|
| id | identificador | |
| codigo | texto, sin distinguir mayúsculas | Único. Es el **código de empresa** que se usa en el autoregistro. |
| nombre | texto, sin distinguir mayúsculas | Obligatorio. |
| nombre_comercial | texto | Opcional. |
| activa | booleano | Por defecto `true`. Si es `false`, toda la empresa queda suspendida al instante (RN-03). |
| zona_horaria | texto (zona IANA, p. ej. `America/Guatemala`) | Obligatoria y válida. Por defecto `America/Guatemala`. |
| gps_precision_maxima_metros | entero | Entre 10 y 1000. Por defecto 100. Una precisión peor que este valor genera la incidencia `gps_impreciso`. |

## CentroCosto

| Campo | Tipo | Reglas |
|---|---|---|
| id, empresa_id | | |
| codigo | texto, sin distinguir mayúsculas | Único dentro de la empresa. |
| nombre | texto, sin distinguir mayúsculas | Obligatorio. |
| padre_id | referencia a CentroCosto | Opcional; vacío en la raíz. Debe ser de la misma empresa. No puede ser el propio centro. |
| ruta | lista de identificadores | **Derivada:** los ancestros desde la raíz. La mantiene el sistema; el usuario no la escribe. Profundidad acotada (hoy, 31 ancestros como máximo). |
| jefe_id | referencia a Perfil | Opcional. Debe ser un admin activo de la misma empresa (RN-05). |

**Invariantes:** no hay ciclos. Al mover un centro, la ruta de todo su subárbol se recalcula.

## Parque

| Campo | Tipo | Reglas |
|---|---|---|
| id, empresa_id | | |
| codigo, nombre | texto | Código único en la empresa. |
| direccion | texto | Opcional. |
| latitud | decimal | Entre −90 y 90. |
| longitud | decimal | Entre −180 y 180. |
| radio_metros | entero | Entre 1 y 10 000. Por defecto 100. |
| centro_costo_id | referencia a CentroCosto | Centro **principal** del parque. |
| activo | booleano | |

## ParqueCentro (centros de costo habilitados por lugar)

| Campo | Tipo | Reglas |
|---|---|---|
| parque_id, centro_costo_id | referencias | De la misma empresa. Par único. |
| principal | booleano | Exactamente uno por parque, y coincide con `Parque.centro_costo_id`. Un centro principal no puede estar inactivo. |
| activo | booleano | |

Al cambiar el centro principal de un parque, el sistema sincroniza automáticamente estas filas y **conserva las históricas** (las desactiva, no las borra).

## Puesto

Catálogo de cargos por empresa: `nombre` (único en la empresa, 1–120 caracteres), `descripcion` y `activo`.

## Perfil (persona)

| Campo | Tipo | Reglas |
|---|---|---|
| id | identificador | Coincide con la identidad de la cuenta de acceso. |
| empresa_id | referencia | |
| centro_costo_id | referencia | De la misma empresa. |
| rol | enumerado `empleado` \| `admin` \| `superadmin` | Lo asigna el sistema, y después solo lo cambia un super admin (RN-07). |
| email | texto, sin distinguir mayúsculas | |
| nombre_completo | texto, sin distinguir mayúsculas | 1–160 caracteres. |
| puesto_id | referencia a Puesto | Opcional. |
| puesto | texto | Puesto declarado en el registro (`Especialista` o texto libre). |
| activo | booleano | Las bajas se hacen poniendo `false`; el perfil no se borra nunca (RN-09). |

## Horario

| Campo | Tipo | Reglas |
|---|---|---|
| empleado_id | referencia a Perfil | |
| dia_semana | entero 1–7 | Día ISO (1 = lunes). Un solo horario por persona y día. |
| hora_entrada, hora_salida | hora local | Deben ser distintas. Si la salida es anterior a la entrada, el turno es **nocturno** y termina al día siguiente. |
| tolerancia_entrada_min, tolerancia_salida_min | entero | Entre 0 y 240. Por defecto 10. |
| activo | booleano | |

## Jornada

| Campo | Tipo | Reglas |
|---|---|---|
| empleado_id | referencia a Perfil | Siempre el usuario autenticado. |
| parque_id | referencia a Parque | Dentro del alcance del empleado. |
| entrada_en | instante | Lo pone el **servidor** al marcar. |
| entrada_lat, entrada_lon | decimal | Rangos geográficos válidos. |
| entrada_precision_metros | decimal ≥ 0 | |
| entrada_dentro_geocerca | booleano | **Calculado por el servidor.** |
| entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros | | **Copia de la geocerca** del parque en el momento de entrar (RN-14). |
| zona_horaria | texto (zona IANA) | **Copia de la zona** de la empresa al entrar. Con ella se decide en qué día se marcó (RN-19). |
| salida_en | instante | Vacío mientras la jornada está abierta. Debe ser posterior a la entrada. Sin duración máxima (RN-16). |
| salida_lat, salida_lon, salida_precision_metros | | Igual que en la entrada. |
| salida_dentro_geocerca | booleano | Calculado por el servidor. |

## Incidencia

`jornada_id`, `empleado_id`, `tipo` (`llegada_tarde` \| `salida_temprana` \| `parque_distinto` \| `gps_impreciso`), `minutos` (opcional) y `detalle`. La genera solo el sistema; ver RN-18.

## AjusteJornada (historial inmutable)

`jornada_id`, `empleado_id`, `ajustado_por`, `motivo` (obligatorio), `entrada_en_anterior`, `salida_en_anterior`, `entrada_en_nueva`, `salida_en_nueva`, el horario que tenía la jornada y `creado_en`. **Solo se insertan filas**; no se pueden modificar ni borrar.

## SolicitudHorasExtras

| Campo | Tipo | Reglas |
|---|---|---|
| empleado_id | referencia a Perfil | Siempre el usuario autenticado. |
| inicio, fin | instante | `fin > inicio` y como máximo 24 h de diferencia. |
| parque_id | referencia a Parque | Lugar donde se hicieron las horas. |
| centro_costo_id | referencia a CentroCosto | Debe estar habilitado para ese parque. |
| jornada_id | referencia a Jornada | Opcional: la jornada que respalda la solicitud (RN-25). |
| justificacion | texto | 10–2000 caracteres, sin contar espacios al inicio y al final. |
| estado | enumerado `pendiente` \| `aprobada` \| `rechazada` \| `cancelada` | Ver la máquina de estados (RN-27). |
| comentario_admin | texto | Opcional, como máximo 2000 caracteres. |
| revisado_por | referencia a Perfil | Obligatorio si está aprobada o rechazada; vacío en los demás estados. |
| revisado_en | instante | Igual que `revisado_por`. |

## RegistroPendiente (autoregistro)

| Campo | Tipo | Reglas |
|---|---|---|
| usuario_id | identidad de la cuenta | Una cuenta ya creada, pero todavía sin perfil. |
| empresa_id | referencia | Se obtiene del código de empresa. |
| email, nombre_completo | texto | |
| puesto | texto | `Especialista` o texto libre. |
| estado | `pendiente` \| `aprobado` \| `rechazado` | |
| centro_costo_id, puesto_id | referencias | Los asigna el admin al aprobar. |
| motivo_rechazo | texto | Obligatorio al rechazar. |
| revisado_por, revisado_en | | Quién decidió y cuándo. |

## Vistas derivadas (no son tablas: se calculan)

### Cumplimiento de jornadas

Una fila por jornada con:

- empleado, parque y zona horaria;
- entrada, salida, si está abierta y las horas trabajadas;
- horario programado del día (entrada, salida y tolerancias);
- minutos de llegada tarde y de salida temprana;
- **minutos extra:** tiempo trabajado después de la salida programada. Solo cuenta si la salida se marcó dentro de la geocerca. Se trunca hacia abajo;
- **solicitud viva** que ya respalda esa jornada, si la hay.

### Reporte de horas extras

Solicitudes con el empleado, el lugar, el centro de costo, el estado, las horas (fin − inicio) y el revisor, para filtrar, sumar y exportar.

Las dos vistas **aplican los mismos permisos de visibilidad** que las tablas de las que salen (RNF-05).
