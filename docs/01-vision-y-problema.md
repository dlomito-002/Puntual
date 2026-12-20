# 01 — Visión y problema

## El problema

El personal de campo trabaja en parques o lugares físicos repartidos, lejos de la oficina. Hoy el control de su trabajo tiene varias debilidades:

1. **No hay certeza de dónde y cuándo se trabajó.** La asistencia se registra a mano o con herramientas que no comprueban la presencia en el lugar, así que se puede marcar desde cualquier sitio.
2. **Las horas extras se piden y aprueban sin respaldo.** Una solicitud no queda ligada a una jornada real, la misma jornada puede pedirse dos veces y el aprobador no tiene evidencia objetiva para decidir.
3. **La aprobación es lenta y opaca.** El empleado no sabe en qué estado está su solicitud ni por qué se rechazó, y el jefe no tiene una bandeja única de pendientes.
4. **La imputación de costos es imprecisa.** Las horas deben cargarse al centro de costo correcto según el lugar, y eso se hace después y a ojo.
5. **No hay trazabilidad.** Cuando alguien corrige una hora, no queda registro de quién lo hizo, por qué, ni cuál era el valor anterior.
6. **La estructura de la empresa cambia.** Aparecen centros, parques y jefes nuevos, y la gente cambia de equipo. Un sistema con datos fijos no aguanta esos cambios.

## La visión

> Que cada hora trabajada y cada hora extra pagada esté **respaldada por evidencia verificable**, se **apruebe rápido por la persona correcta** y quede **imputada al centro de costo correcto**, con un historial que no se pueda alterar.

## Qué quiere lograr Carrousel

| Objetivo | Cómo se ve cuando está logrado |
|---|---|
| **Asistencia verificable** | El empleado marca entrada y salida desde el teléfono. El sistema guarda su posición y decide en el servidor si estaba dentro del parque. |
| **Horas extras con respaldo** | Una solicitud puede ligarse a la jornada que la justifica. El sistema detecta el tiempo trabajado después del horario y lo propone como solicitud. |
| **Aprobación jerárquica en tiempo real** | Cada solicitud le llega al administrador responsable del equipo, y el empleado ve el resultado al instante con el comentario del aprobador. |
| **Imputación correcta** | Cada solicitud indica el lugar y uno de los centros de costo habilitados para ese lugar. |
| **Control del cumplimiento** | El admin ve llegadas tarde, salidas tempranas, marcajes fuera del parque y GPS impreciso, sin revisar nada a mano. |
| **Trazabilidad total** | Toda corrección deja un registro permanente con motivo, valores anterior y nuevo, autor y fecha. |
| **Escalable a toda la empresa** | Centros, parques, jefes y horarios se configuran desde la app; agregar una empresa nueva no requiere tocar código. |

## Para quién

- **Empleado o especialista de campo:** necesita marcar rápido, ver sus horas y pedir horas extras sin papeleo.
- **Administrador o jefe de equipo:** necesita aprobar con evidencia, ver el cumplimiento de su gente y corregir errores dejando constancia.
- **La empresa (RR. HH., finanzas):** necesita reportes confiables de horas aprobadas y pendientes por centro de costo, listos para exportar.

## Fuera de alcance (por ahora)

- Cálculo de nómina o del valor monetario de las horas extras.
- Roles distintos de `empleado`, `admin` y `superadmin`.
- Seguimiento continuo de la ubicación. Solo se registra la posición en el momento de marcar.
