---
id: T1-282
titulo: Plan: seguimientos de la revisión de las PR #294, #295 y #297
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan los seguimientos que dejó la sesión de revisión sobre las PR humanas #294 (T1-206, bienes), #295 (T1-269, auditoría) y #297 (T1-278, API), ninguna integrada todavía:

- abrir las tareas de los hallazgos que por el corte de alcance (`plan/decisiones.md`, 2026-12-10) abren tarea: el medio de seguridad de la conciliación de fotos (T1-283 en `plataforma/archivos` y T1-285 en `modulos/bienes`, un módulo por tarea) y el control con efecto legal sin test (T1-284, `modulos/bienes`);
- en `plan/decisiones.md`, «Aceptadas por delegación», y en la sección a de `plan/handoff-cierre.md`, la decisión delegada de la #297 sobre la cola en memoria de auditorías fallidas del modo degradado, y la tarea que cumple sus condiciones (T1-286, `apps/api`);
- en la sección e del handoff, los bajos de la #294 y de la #295, y en la c el cambio del CI que es archivo de control.

No toca código ni archivos de control.

## Criterio de aceptación

- T1-283 (`plataforma/archivos`, humana, depende de T1-205): `consultar` expone el modo y la fecha de retención del objeto (y la retención mínima del almacén), sin confundir «sin retención» con «sin permiso para leerla», y sigue devolviendo el `ContentType` tal como lo guarda S3, con tests contra MinIO.
- T1-285 (`modulos/bienes`, humana, depende de T1-206 y T1-283): la conciliación no da por guardada una foto cuyo objeto no tiene retención COMPLIANCE suficiente o cuyo `ContentType` no es el tipo de la intención; queda `fallida` con el motivo en la auditoría.
- T1-284 (`modulos/bienes`, humana, depende de T1-206): test del control «informe inicial de la línea cerrado» que pasa por `candadoDelInformeSinEsperar` y no corta antes en `lineaDelInformeCerrado` (contrato 6.3.5), y del camino «candado ocupado».
- `plan/decisiones.md`, «Aceptadas por delegación», y handoff sección a: fila del 2026-12-14 «Cola en memoria de las auditorías fallidas del modo degradado» (#297, por delegación), con sus condiciones (pérdida no silenciosa) y la nota en el ADR 0019 §3, que hace T1-286.
- T1-286 (`apps/api`, humana, depende de T1-278): las condiciones 1 a 4 de la decisión (contenido completo en el `log.error`, último intento al cerrar la API, tope con fusión de los intermedios, errores permanentes fuera de la cola), la nota del ADR 0019 §3 y la corrección de «Límites conocidos» de T1-278, con tests.
- Handoff sección e, filas del 2026-12-14: la corrida de la conciliación que se traba en una foto con un error inesperado (#294, bajo) y `max_connections` del Postgres de CI (#295). Sección c, «CI y Playwright»: la fila de `max_connections` en `.github/workflows/ci.yml`.
- `node herramientas/tareas.mjs`, `node herramientas/trazabilidad.mjs` y `pnpm lint` pasan.

## Fuentes

- Revisión de las PR #294, #295 y #297, sesión del 2026-12-14; regla de delegación de Lorenzo (`plan/decisiones.md`).
- `origin/tarea/T1-206` (`ce7e262`, PR #294): `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` (`buscarEnElAlmacen`, líneas 88 a 115; `motivoParaNoAsentar`, 146 a 158; `proximaPendiente`, 206 a 230, con el orden de la 215; `conciliarFotosPendientes`, 286 a 305, la transacción en 293 a 296), `conciliacionDeFotos.test.ts` (el bloque «controles de la observación…», líneas 437 a 523, con los casos en 500 a 505), `src/aplicacion/observaciones.ts` (`candadoDelInformeSinEsperar`, 117 a 127; `lineaDelInformeCerrado`, 337 a 345; `exigirObservableConCandado`, 347 a 357) y `src/dominio/observacion.ts` (`exigirInformeAbierto`, línea 237).
- `origin/desarrollo` (`6bbbe04`): `plataforma/archivos/src/almacen.ts` (`subir` con `ObjectLockMode` y `ObjectLockRetainUntilDate`, líneas 112 a 130; `ArchivoConsultado`, 33 a 41; `consultar`, 172 a 188), `src/s3.ts` (`cabeceraDelObjeto`, 33 a 57; `asegurarBucketConBloqueo` no fija regla de retención por omisión, 63 a 81), `src/almacen.test.ts` (bloque `consultar`, línea 286; el `toEqual` de 293 a 299) y `modulos/bienes/db/migraciones/0008-archivo-de-las-fotos.sql` (columna `tipo`, línea 23).
- `origin/tarea/T1-269` (`6d5412f`, PR #295): `plataforma/auditoria/src/terceros.test.ts` (cierre de las bases en `afterEach`, líneas 722 a 730); `.github/workflows/ci.yml` (servicio `postgres`, líneas 20 y 56, sin `max_connections`) frente a `docker-compose.yml:9` (`max_connections=400`).
- `origin/tarea/T1-278` (`c3b077c`, PR #297): `apps/api/src/modoDegradado.ts` (la cola `pendientes`, línea 167; `auditarPendientes`, 197 a 203; el encolado y el `log.error`, 222 a 239) y las Notas de la tarea («Hecho» y «Límites conocidos»); [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md), punto 3 de la Decisión.

## Notas

- Creada el 2026-12-14; `hecha` al integrarse. Los ids T1-282 a T1-286 estaban libres en `origin/desarrollo` y en las ramas `origin/tarea/*` (la más alta, T1-280).
- **Orden de integración:** las tareas nuevas y las filas citan líneas de las ramas de T1-206, T1-269 y T1-278, que todavía no están en `desarrollo`; cada cita lo dice. Esta PR se puede integrar antes que ellas: T1-284 y T1-285 dependen de T1-206 y no se toman hasta que la #294 entre; T1-286 depende de T1-278 y no se toma hasta que la #297 entre.
- **Humanas (instrucción 9 de T0-30):** T1-283 toca `plataforma/archivos` (evidencias inalterables, ADR 0002; zona marcada en `docs/automatizacion.md`, «Decisiones humanas»); T1-284 y T1-285 dependen de T1-206, humana y sin integrar, y tocan un control con efecto legal; T1-286 depende de T1-278, humana y sin integrar, y toca la auditoría del STC. Ninguna tarea automática depende de ellas.
- **Un módulo por tarea:** el arreglo del hallazgo de la #294 necesita los dos módulos; `plataforma/archivos` expone los datos (T1-283) y `modulos/bienes` los consume (T1-285). T1-284 y T1-285 son del mismo módulo y tocan el mismo archivo de test; no dependen entre sí, pero conviene tomarlas en serie.
- El hallazgo de la corrida trabada (#294) es bajo y no es de seguridad ni de plazos: va a la sección e, no a T1-285.
- La fila de `max_connections` es deuda (sección e) y además archivo de control (sección c): la #295 ya no la necesita (cierra sus bases en `afterEach`), así que no frena integraciones y no vuelve a la etapa.
- **Decisión de la #297:** la rama de T1-278 (`c3b077c`) no cumple ninguna de las cuatro condiciones ni suma la nota del ADR 0019 (`git diff origin/desarrollo...origin/tarea/T1-278` no toca `docs/adr/`). Se abre T1-286 en vez de dar la condición por cumplida: las filas de `decisiones.md` y del handoff la citan y dicen que la decisión no está cumplida hasta que T1-286 (o la #297, si las incorpora) se integre. La #297 no debería integrarse sin T1-286 en curso. Lo señaló la revisión independiente de esta PR.
- No toca código, archivos de control ni `docs/fuentes/`.
