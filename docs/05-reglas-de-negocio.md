# 05 — Reglas de negocio

Invariantes que el sistema debe cumplir **siempre**, las valide quien las valide. Se aplican en el servidor; el cliente puede adelantarlas solo para comodidad.

Cada regla debe tener al menos una prueba automática en el nuevo sistema que intente violarla **saltándose la app**.

## Organización

- **RN-01:** la empresa es la raíz. Ninguna fila de negocio puede referenciar a otra de una empresa distinta.
- **RN-02:** los centros de costo forman un árbol sin ciclos. Un centro no puede ser su propio padre ni ancestro de sí mismo. La ruta de ancestros la mantiene el sistema y se recalcula en todo el subárbol al mover un centro.
- **RN-03:** desactivar una empresa corta **de inmediato** toda lectura y escritura de sus usuarios. Los procesos de sistema que actúan en su nombre (por ejemplo, invitar) también lo verifican explícitamente.
- **RN-04:** el **autorizador** de una persona es el jefe de su centro o, si no lo tiene, el del ancestro más cercano que lo tenga.
- **RN-05:** el jefe de un centro debe ser un admin **activo** de la **misma empresa**. Si se da de baja, deja de ser admin (o superadmin) o cambia de empresa, se quita automáticamente como jefe, sin bloquear el cambio que lo provocó.
- **RN-06:** un parque tiene exactamente un CECO principal, que siempre está habilitado y activo. Los adicionales se activan y desactivan, pero nunca se borran si tienen historial.

## Personas, roles y altas

- **RN-07:** nadie puede asignarse ni cambiarse el rol, la empresa o el centro. Los fija el sistema, mediante una invitación o la aprobación de un alta, y después solo los cambia un super admin de la empresa, nunca los suyos. Así una empresa no puede quedarse sin ninguno.
- **RN-08:** si la cuenta pierde sus datos de rol o alcance, el perfil se **desactiva**. Restaurar esos datos **no** reactiva una baja: reactivar es una decisión explícita. Las sesiones de antes de la baja no vuelven a valer.
- **RN-09:** las personas se dan de baja desactivándolas. No se puede borrar una cuenta que tenga jornadas, solicitudes, revisiones firmadas o ajustes.
- **RN-10:** una persona solo puede pertenecer a una empresa. Para cambiarla de empresa, se da de baja y se crea una cuenta nueva.
- **RN-11:** un alta por código de empresa siempre termina como `empleado`. El admin que aprueba solo puede asignar un centro de **su** subárbol. El puesto declarado se conserva.
- **RN-12:** al solicitar el alta, el nombre declarado se convierte en el nombre del perfil, no el prefijo del correo.

## Jornada y geocerca

- **RN-13:** la decisión de si un marcaje está "dentro de la geocerca" la toma el **servidor**, calculando la distancia sobre la esfera terrestre entre la posición enviada y el centro del parque, y comparándola con el radio. Se guarda por separado para la entrada y para la salida.
- **RN-14:** al entrar se guarda una **copia de la geocerca** (latitud, longitud y radio). La salida se considera dentro si cae en la geocerca **actual** o en la **guardada al entrar**.
- **RN-15:** cada persona tiene como máximo **una jornada abierta**.
- **RN-16:** una jornada **no tiene duración máxima** al cerrarse. Es preferible un turno largo y visible a una persona bloqueada con una jornada que no puede cerrar. La salida debe ser posterior a la entrada.
- **RN-17:**
  - **Entrada:** solo en parques activos del alcance del empleado.
  - **Salida:** se permite aunque el parque se haya desactivado después de entrar.
  - El instante de entrada y salida lo fija el servidor, no el dispositivo.
- **RN-18:** al cerrar una jornada, o al ajustarla, el sistema genera automáticamente las incidencias que correspondan. Se calculan igual cierre o no la salida con coordenadas. Tras un ajuste solo cuentan las de las horas corregidas; las anteriores se conservan en el historial del ajuste.

| Incidencia | Condición |
|---|---|
| `llegada_tarde` | Entrada posterior a la hora programada más la tolerancia de entrada. Guarda los minutos. |
| `salida_temprana` | Salida anterior a la hora programada menos la tolerancia de salida. Guarda los minutos. |
| `parque_distinto` | La jornada se registró en un parque de un centro de costo distinto al de la persona. |
| `gps_impreciso` | La precisión de la entrada o de la salida es peor que el umbral de la empresa. |

- **RN-19:** el horario del día se busca por el **día local de la entrada**, en la zona horaria de la empresa. Los turnos nocturnos terminan al día siguiente. La jornada **guarda el horario vigente al entrar**: cambiarlo después no altera las jornadas ya marcadas.
- **RN-20:** el **ajuste** de una jornada:
  - lo hace un admin del subárbol, que también puede ajustar la suya;
  - exige un motivo;
  - guarda los valores anteriores y nuevos en un historial **inmutable**;
  - **no** vuelve a validar la geocerca, porque corrige tiempos y no marcajes: el parque distinto y el GPS impreciso se quedan como estaban;
  - no admite horas futuras, ni horas que se crucen con otra jornada de la misma persona, ni volver a abrir una jornada cerrada;
  - si lleva la entrada a otro día local, usa el horario vigente de ese día; en el día en que se marcó la entrada vale siempre el guardado entonces (RN-19).
- **RN-21:** las operaciones internas especiales (el ajuste y la sincronización del CECO principal) se habilitan con marcas que **el cliente no puede fijar ni adivinar**.

## Solicitudes de horas extras

- **RN-22:** la crea únicamente la propia persona, activa, en estado `pendiente`, sin revisor ni comentario.
- **RN-23:** el centro de costo debe estar **habilitado y activo para el lugar** elegido, y ambos deben ser de la empresa.
- **RN-24:** una persona no puede tener **dos solicitudes vivas con rangos solapados**. Las rechazadas y las canceladas liberan el rango.
- **RN-25:** si la solicitud se liga a una jornada, esa jornada debe:
  - ser de la propia persona;
  - ser del **mismo lugar** que la solicitud;
  - estar cerrada;
  - tener la salida **dentro de la geocerca**;
  - contener por completo el rango `[inicio, fin]`.
- **RN-26:** una jornada respalda **como máximo una solicitud viva**. Rechazarla o cancelarla libera la jornada. Si un ajuste posterior mueve la salida, la solicitud conserva su rango y el admin decide al revisarla.
- **RN-27:** máquina de estados:

```
            ┌──► aprobada   (revisor obligatorio)
pendiente ──┼──► rechazada  (revisor obligatorio)
            └──► cancelada  (solo el dueño; sin revisor)
```

Los estados `aprobada`, `rechazada` y `cancelada` son **finales**.

- **RN-28:** la revisión exige que:
  - `revisado_por` y `revisado_en` estén presentes si y solo si el estado es `aprobada` o `rechazada`;
  - el revisor sea un admin **activo**, de la **misma empresa** y **distinto** del solicitante.

  Esto se cumple incluso cuando escribe un proceso del sistema.
- **RN-29:** desactivar a un admin le impide firmar nuevas revisiones, pero **conserva** las que ya firmó. Si se reasigna una solicitud a otra persona o empresa, se vuelve a validar al revisor.
- **RN-30:** el admin solo revisa solicitudes de su subárbol, y una solicitud cancelada ya no se puede revisar.

## Detección de horas extra

- **RN-31:** los **minutos extra** de una jornada son el tiempo entre la salida programada del día y la salida real, truncado hacia abajo. Solo cuentan si la salida se marcó dentro de la geocerca y hay un horario para ese día.
- **RN-32:** se proponen como "detectadas" las jornadas propias de los últimos **14 días** con **15 minutos extra o más** y sin solicitud viva. El rango propuesto termina en la salida real y empieza en la salida menos los minutos extra, sin ser nunca anterior a la entrada. Lo que ya cubre otra solicitud viva, aunque no esté ligada a la jornada (pudo pedirse por adelantado), no se propone: si queda un tramo de 15 minutos o más sin pedir, se propone solo ese tramo (el más largo, si hay varios).

## Tiempo

- **RN-33:** todos los instantes se guardan con zona horaria. Los totales de "hoy", "semana" y "mes" se calculan en la **zona horaria de la empresa**, no en la del dispositivo.
