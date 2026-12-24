# 07 — Plan de reconstrucción

Orden sugerido para reconstruir Carrousel desde cero en un stack nuevo. Cada fase termina con sus pruebas pasando y entrega algo utilizable.

## Antes de elegir el stack: preguntas que debe responder

| Necesidad | Por qué importa |
|---|---|
| ¿Dónde se aplican los permisos por fila y por campo? | RNF-01 y RNF-04. Puede ser en la base de datos o en una capa de servicio única, pero **nunca** en el cliente. |
| ¿Cómo se garantiza que no haya solapes ni doble respaldo cuando hay escrituras simultáneas? | RN-24 y RN-26. Hacen falta restricciones atómicas, no solo una comprobación previa. |
| ¿Cómo se invalidan los privilegios de inmediato? | RNF-03. La sesión sola no basta: hay que consultar el perfil vigente en cada petición. |
| ¿Hay suscripción en tiempo real que respete los permisos? | RNF-14 y RP-05. |
| ¿Se pueden calcular distancias geográficas y fechas en la zona horaria de la empresa en el servidor? | RN-13, RN-19 y RN-33. |
| ¿Auth con OAuth de Google para móvil y datos de autorización que solo escribe el servidor? | RNF-08. |
| ¿Se puede probar el backend real en la integración continua? | RNF-21 y RNF-23. |

## Fases

### Fase 0 — Cimientos
- Repositorio, integración continua, versionado del esquema y arnés de pruebas contra un backend real.
- **Hecho cuando:** la integración continua levanta el backend vacío y ejecuta una prueba trivial.

### Fase 1 — Organización y seguridad base
- Empresas, árbol de centros de costo, parques, puestos y perfiles.
- Autorización: cerrada por defecto, aislamiento entre empresas, rol y alcance escritos solo por el servidor, revocación inmediata.
- Reglas: RN-01 a RN-10, RP-01 a RP-06, RNF-01 a RNF-04.
- **Hecho cuando:** pasan las pruebas entre empresas y la de degradar a un admin con su sesión vieja.

### Fase 2 — Acceso y altas
- Login (correo y Google), recuperación de contraseña, enrutado inicial.
- Invitación de usuarios (C3) y autoregistro con código de empresa (A4, C2).
- Reglas: RN-11, RN-12, RNF-07, RNF-08.

### Fase 3 — Jornada con geocerca
- Marcaje de entrada y salida, cálculo de la geocerca en el servidor, copia de la geocerca al entrar, parque desactivado durante el turno y jornada olvidada.
- Dashboard básico con horas de hoy, semana y mes.
- Reglas: RN-13 a RN-17, RN-33, RNF-13.

### Fase 4 — Horas extras y aprobaciones
- Solicitud con lugar y CECO habilitado, sin solapes, cancelación y revisión con firma válida.
- Bandeja del admin y actualización en tiempo real.
- Reglas: RN-06, RN-22 a RN-24, RN-27 a RN-30, RNF-14.

### Fase 5 — Horarios, cumplimiento y ajustes
- Horarios semanales y turnos nocturnos.
- Incidencias automáticas, ajustes con historial inmutable y vista de cumplimiento.
- Configuración de la empresa: zona horaria y umbral de GPS.
- Reglas: RN-18 a RN-21, RNF-09, RNF-15.

### Fase 6 — Horas extra detectadas y reportes
- Ligar solicitudes con jornadas, minutos extra y tarjetas de horas extra detectadas.
- Reportes con totales y CSV.
- Gestión de personas (6c) y de parques con sus centros de costo (6d), solo para el super admin.
- Reglas: RN-06 a RN-08, RN-25, RN-26, RN-31, RN-32, RNF-05.

### Fase 7 — Herramientas y cierre
- Importador de CECO, consola de pruebas y verificador del entorno desplegado.
- Pruebas extremo a extremo de los flujos críticos y cobertura del 80 % o más.

### Fase 8 — App Android
- APK instalable directa que abre la web publicada (RNF-17), con el GPS y los permisos de Android (RNF-13, RNF-18) y un aviso propio sin conexión (8a).
- Acceso con Google desde el navegador del sistema y enlaces de los correos que se abren en la app (RNF-08) (8b).
- Guardar el CSV del reporte, APK firmada y su compilación en la integración continua (8c).

## Migración de datos desde el sistema actual

### Qué migrar, en orden

Hay que respetar las dependencias:

1. Empresas.
2. Centros de costo, de la raíz a las hojas.
3. Puestos.
4. Parques.
5. Centros por parque, **incluidos los inactivos**.
6. Cuentas y perfiles, **incluidos los inactivos**.
7. Jefes de centro.
8. Horarios.
9. Jornadas, con su copia de la geocerca.
10. Incidencias.
11. Ajustes.
12. Solicitudes, con revisor y jornada ligada.
13. Altas pendientes o resueltas.

### Qué conservar sin cambios
- **Identificadores**: así las referencias y las exportaciones previas siguen siendo válidas.
- **Instantes originales**, con su zona horaria. No se recalculan.
- **Resultados de geocerca ya calculados**: `entrada_dentro_geocerca` y `salida_dentro_geocerca` son evidencia histórica y **no** se recalculan con las geocercas actuales.
- **Historial de ajustes e incidencias**, tal cual.
- **Firmas de revisión**, aunque el revisor esté inactivo hoy.

### Identidades de acceso
- Si el nuevo proveedor de autenticación no puede importar las contraseñas, hay que planificar un **restablecimiento de contraseña masivo** o un acceso federado (Google).
- El vínculo entre la cuenta y el perfil debe mantenerse mediante el identificador o el correo.

### Validación tras migrar

Comprobaciones mínimas antes de dar por buena la migración:

- [ ] Los recuentos por entidad y por empresa coinciden entre el sistema antiguo y el nuevo.
- [ ] Ninguna referencia cruza empresas (RN-01).
- [ ] No hay ciclos en los centros y las rutas están recalculadas (RN-02).
- [ ] Cada parque tiene exactamente un CECO principal activo (RN-06).
- [ ] No hay más de una jornada abierta por persona (RN-15).
- [ ] No hay solicitudes vivas solapadas ni jornadas con más de una solicitud viva (RN-24, RN-26).
- [ ] Todas las revisiones cumplen la coherencia de la firma (RN-28).
- [ ] Los totales del reporte de horas aprobadas y pendientes por empresa y CECO coinciden con el sistema antiguo.
- [ ] Una muestra de personas de cada rol puede entrar y ve exactamente lo mismo que antes.

### Corte
- Congelar las escrituras en el sistema antiguo, hacer la migración final y validar.
- Cambiar los clientes al sistema nuevo.
- Mantener el sistema antiguo **en solo lectura** durante un periodo de convivencia acordado antes de apagarlo.
