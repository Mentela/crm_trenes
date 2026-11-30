---
id: T1-80
titulo: Acceso: procedimiento de solicitud y convenio modelo versionados, silencio de 15 días hábiles y convenios a ajustar
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: [T1-59]
requisitos: [REQ-ACC-002, REQ-ACC-003, REQ-ACC-005]
requiere_humano: true
---

## Objetivo

Versionar el procedimiento de solicitud de acceso y el convenio modelo con su presentación ante la AR y el silencio de 15 DH, y marcar los convenios que hay que ajustar. Son textos con efecto legal: los aprueba una persona.

## Criterio de aceptación

- El procedimiento tiene versiones (borrador, presentado, aprobado, reemplazado) con constancia de presentación y acto de aprobación; a lo sumo una aprobada vigente; cada solicitud guarda la versión con la que se tramitó; **Separación de funciones:** crear, presentar o aprobar una versión del procedimiento o del convenio modelo exige, en el caso de uso, el rol `concesionario` en `usuario.roles`; un operador o un subcontratista recibe 403 (test). El procedimiento y el modelo son únicos de la concesión, no por operador. Cualquier operador autenticado lee solo la versión aprobada vigente (o utilizable por silencio) de cada uno; los borradores y las presentadas solo los lee el concesionario (test: un operador lee la aprobada y recibe 404 en un borrador). la lista de pendientes de la transición lo muestra hasta su presentación y, desde la TdP sin ella, la exposición de 1.000 UP por día.
- Presentar una versión del modelo abre un reloj de 15 DH; vencido sin respuesta, queda «utilizable por silencio» con la fecha.
- Un convenio firmado con una versión no aprobada queda «a ajustar» cuando se aprueba otra, y sale listado con la diferencia hasta registrar la adenda; el convenio solo se registra con una versión del modelo existente.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión del procedimiento o del modelo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión del procedimiento o del modelo.
- Pasa REQ-ACC-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-005 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-59), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2; técnico 2.1.1.8, 5.4.1 y 5.4.2.3; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): separación de funciones (hallazgo: un operador podía crear y aprobar su propia versión del procedimiento).
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): el operador lee la versión aprobada vigente y no los borradores.

### Plan (T1-80, sesión autónoma)

1. Dominio puro (`dominio/versiones.ts`): estados, 15 DH con el calendario administrativo de `@crm/plazos`, «utilizable por silencio», validación de presentación y aprobación, regla de «a ajustar» y atraso desde la TdP (1.000 UP por día). Tests unitarios primero.
2. Migración `0003`: tabla `versiones` (empresa, documento, número, estado, presentación, aprobación, reemplazo, `silencio_vence_el`), índices únicos parciales (una presentada y una aprobada por documento), trigger que congela el contenido y solo deja avanzar el estado; `solicitudes.procedimiento_version_id`; `convenios.modelo_version_id` con `check … not valid`; tabla `adendas`.
3. Casos de uso (`aplicacion/versiones.ts`, cambios en `solicitudes.ts` y `convenios.ts`) con auditoría y evento en la transacción; rutas y esquemas; tests de integración (`http/versiones.test.ts`) contra la base real.
4. SPEC.md, eventos en `contratos.ts`, `docs/arquitectura.md`, `pnpm verificar`.

### Qué se hizo

- Versiones del procedimiento (`/acceso/procedimiento/versiones`) y del convenio modelo (`/acceso/convenio-modelo/versiones`): alta en borrador, presentación con fecha y constancia, aprobación con fecha y acto; a lo sumo una aprobada vigente (la anterior queda reemplazada) y una presentada pendiente (una presentación nueva reemplaza a la pendiente). Crear, presentar y aprobar exigen el rol `concesionario` y la empresa de la concesionaria (403); la vigente la lee cualquier usuario autenticado y las demás solo el concesionario con la concesionaria en su alcance (404).
- Modelo: presentar abre el reloj de 15 DH (sin fines de semana ni feriados nacionales); vencido sin aprobación queda «utilizable por silencio» con la fecha, y es vigente.
- Cada solicitud guarda la versión aprobada del procedimiento con la que se tramitó (`procedimientoVersion`). El convenio se registra con `modeloVersionId`, que tiene que existir (antes era el texto libre `modeloVersion`; la respuesta sigue trayendo `modeloVersion` como `v1`, `v2`…). Un convenio firmado con una versión nunca aprobada queda «a ajustar» cuando hay otra aprobada: sale en `GET /acceso/convenios?aAjustar=true` con `ajuste` (firmado con / aprobado) hasta registrar la adenda (`POST /acceso/convenios/:id/adendas`).
- `GET /acceso/pendientes-de-transicion` (solo concesionario): procedimiento y modelo hasta registrar su presentación; desde la TdP sin presentación, `atraso` con días y exposición en UP.
- Eventos nuevos: `acceso.version-creada`, `acceso.version-presentada`, `acceso.version-aprobada` y `acceso.adenda-registrada`; campos agregados compatibles en `acceso.solicitud-recibida` (`procedimientoVersionId`) y `acceso.convenio-registrado` (`modeloVersionId`).
- Requisitos REQ-ACC-002, REQ-ACC-003 y REQ-ACC-005 en `hecho`, con tests que los nombran (`dominio/versiones.test.ts`, `http/versiones.test.ts`, `db/migraciones.test.ts`).
- Verificación: `DATABASE_URL=…/crm_t1_80 pnpm verificar` en verde (lint, tipos, límites, trazabilidad y 159 archivos de test). Sin pantallas: no aplica e2e.

### Decisiones e interpretaciones (para quien revisa la PR, `requiere_humano`)

- Las versiones no se editan: un cambio es siempre una versión nueva. Por eso el criterio general de «edición» (empresa inmutable, mover a un ramal fuera del alcance) no aplica: los documentos son de toda la concesión, sin línea ni ramal, y la base rechaza cambiar el contenido de una versión (test en `db/migraciones.test.ts`).
- Presentar una versión nueva reemplaza a la presentada pendiente (si no, una AR que no responde trabaría todo cambio). La que ya fue utilizable por silencio lo sigue siendo como hecho, y los convenios firmados con ella quedan a ajustar cuando se apruebe otra.
- «A ajustar» se calcula al leer: firmado con una versión que nunca se aprobó, con otra aprobada vigente y sin adenda. Si la versión con la que se firmó se aprueba después, no se ajusta. El convenio solo exige que la versión exista (cualquier estado, también borrador), como dice el criterio; restringirlo a presentadas o aprobadas lo decide una persona.
- Exposición de 1.000 UP por día: cuenta cada día empezado desde la fecha de la TdP inclusive y cuenta la presentación, no la aprobación («Interpretación: validar con el asesor», REQ-ACC-002).
- La lista de pendientes vive en este módulo (`GET /acceso/pendientes-de-transicion`) porque todavía no hay una lista de la transición común; cuando exista, la puede armar con los eventos `acceso.version-presentada`.
- El vencimiento del silencio se guarda al presentar: si después se carga un feriado puente de ese período (`CargaAnual`), no se recalcula.
- La revisión de `/delta4c-dev:revision` se hizo con las listas de los roles `revisor-codigo` y `revisor-seguridad` en la misma sesión, porque esta sesión no tiene herramienta de subagentes. Corregido: la aprobación no puede tener fecha anterior a la de la versión aprobada vigente que reemplaza.
