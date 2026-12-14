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

Cargar en el plan los seguimientos que dejó la sesión de revisión sobre las PR humanas #294 (T1-206, bienes), #295 (T1-269, auditoría) y #297 (T1-278, API), que se integraron en `desarrollo` mientras esta PR estaba abierta, sin los arreglos de la revisión:

- abrir las tareas de los hallazgos que por el corte de alcance (`plan/decisiones.md`, 2026-12-10) abren tarea: el medio de seguridad de la conciliación de fotos (T1-283 en `plataforma/archivos` y T1-285 en `modulos/bienes`, un módulo por tarea) y el control con efecto legal sin test (T1-284, `modulos/bienes`);
- en `plan/decisiones.md`, «Aceptadas por delegación», y en la sección a de `plan/handoff-cierre.md`, la decisión delegada de la #297 sobre la cola en memoria de auditorías fallidas del modo degradado, y la tarea que cumple sus condiciones (T1-286, `apps/api`);
- en la sección e del handoff, los bajos de la #294 y de la #295, y en la c el cambio del CI que es archivo de control.

No toca código ni archivos de control.

## Criterio de aceptación

- T1-283 (`plataforma/archivos`, humana, depende de T1-205): `consultar` expone el modo y la fecha de retención del objeto (y la retención mínima del almacén), sin confundir «sin retención» con «sin permiso para leerla», y sigue devolviendo el `ContentType` tal como lo guarda S3, con tests contra MinIO.
- T1-285 (`modulos/bienes`, humana, depende de T1-206 y T1-283): la conciliación no da por guardada una foto cuyo objeto no tiene retención COMPLIANCE suficiente o cuyo `ContentType` no es el tipo de la intención; queda `fallida` con el motivo en la auditoría.
- T1-284 (`modulos/bienes`, humana, depende de T1-206): test del control «informe inicial de la línea cerrado» que pasa por `candadoDelInformeSinEsperar` y no corta antes en `lineaDelInformeCerrado` (contrato 6.3.5), y del camino «candado ocupado».
- `plan/decisiones.md`, «Aceptadas por delegación», y handoff sección a: fila del 2026-12-14 «Cola en memoria de las auditorías fallidas del modo degradado» (#297, por delegación), con sus condiciones (pérdida no silenciosa) y la nota en el ADR 0019 §3, que hace T1-286.
- T1-286 (`apps/api`, humana, depende de T1-278, ya hecha): las condiciones 1 a 4 de la decisión (contenido completo en el `log.error`, último intento al cerrar la API, tope con fusión de los intermedios, errores permanentes fuera de la cola), la nota del ADR 0019 §3 y la corrección de «Límites conocidos» de T1-278, con tests.
- Handoff sección e, filas del 2026-12-14: la corrida de la conciliación que se traba en una foto con un error inesperado (#294, bajo) y `max_connections` del Postgres de CI (#295). Sección c, «CI y Playwright»: la fila de `max_connections` en `.github/workflows/ci.yml`.
- `node herramientas/tareas.mjs`, `node herramientas/trazabilidad.mjs` y `pnpm lint` pasan.

## Fuentes

- Revisión de las PR #294, #295 y #297, sesión del 2026-12-14; regla de delegación de Lorenzo (`plan/decisiones.md`).
- `origin/desarrollo` (`139e0eb`, la #294 integrada; el código de bienes es el de `ce7e262`, la rama de T1-206): `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` (`buscarEnElAlmacen`, líneas 88 a 115; `motivoParaNoAsentar`, 146 a 158; `proximaPendiente`, 206 a 230, con el orden de la 215; `conciliarFotosPendientes`, 286 a 305, la transacción en 293 a 296), `conciliacionDeFotos.test.ts` (el bloque «controles de la observación…», líneas 437 a 523, con los casos en 500 a 505), `src/aplicacion/observaciones.ts` (`candadoDelInformeSinEsperar`, 117 a 127; `lineaDelInformeCerrado`, 337 a 345; `exigirObservableConCandado`, 347 a 357) y `src/dominio/observacion.ts` (`exigirInformeAbierto`, línea 237).
- `origin/desarrollo` (`56a085b`; `plataforma/archivos` sin cambios desde `6bbbe04`): `plataforma/archivos/src/almacen.ts` (`subir` con `ObjectLockMode` y `ObjectLockRetainUntilDate`, líneas 112 a 130; `ArchivoConsultado`, 33 a 41; `consultar`, 172 a 188), `src/s3.ts` (`cabeceraDelObjeto`, 33 a 57; `asegurarBucketConBloqueo` no fija regla de retención por omisión, 63 a 81), `src/almacen.test.ts` (bloque `consultar`, línea 286; el `toEqual` de 293 a 299) y `modulos/bienes/db/migraciones/0008-archivo-de-las-fotos.sql` (columna `tipo`, línea 23).
- `origin/desarrollo` (`89b4cc1`, la #295 integrada con `6d5412f`): `plataforma/auditoria/src/terceros.test.ts` (cierre de las bases en `afterEach`, líneas 722 a 730); `.github/workflows/ci.yml` (servicio `postgres`, líneas 20 y 56, sin `max_connections`) frente a `docker-compose.yml:9` (`max_connections=400`).
- `origin/desarrollo` (`27985e0`, la #297 integrada con el head `c3b077c`): `apps/api/src/modoDegradado.ts` (la cola `pendientes`, línea 167; `auditarPendientes`, 197 a 203; el encolado y el `log.error`, 222 a 239) y las Notas de la tarea («Hecho» y «Límites conocidos»); [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md), punto 3 de la Decisión. `origin/tarea/T1-278` (`c3b077c..8ca700a`, fuera de la integración): el trabajo del que parte T1-286.

## Notas

- Creada el 2026-12-14; `hecha` al integrarse. Los ids T1-282 a T1-286 estaban libres en `origin/desarrollo` y en las ramas `origin/tarea/*` (T1-280 y T1-281 ya existían).
- **Orden de integración (actualizado el 2026-12-14):** mientras esta PR estaba abierta se integraron en `desarrollo` la #294 (T1-206, `139e0eb`), la #295 (T1-269, `89b4cc1`), la #297 (T1-278, `27985e0`, head `c3b077c`) y la #287 (T1-248, `56a085b`); la rama de esta PR ya tiene `desarrollo` mezclado. Las citas de las tareas nuevas y de las filas son de `origin/desarrollo` (el código integrado de bienes, archivos, auditoría y API es el mismo que se revisó en las ramas). T1-206 y T1-278 están hechas: T1-284 y T1-286 quedan tomables; T1-285 espera a T1-283, que depende de T1-205 (hecha) y también es tomable.
- **Humanas (instrucción 9 de T0-30):** T1-283 toca `plataforma/archivos` (evidencias inalterables, ADR 0002; zona marcada en `docs/automatizacion.md`, «Decisiones humanas»); T1-284 prueba un control con efecto legal (contrato 6.3.5); T1-285 depende de T1-283 y toca un medio de seguridad de las evidencias; T1-286 toca la auditoría del STC. Ninguna tarea automática depende de ellas.
- **Un módulo por tarea:** el arreglo del hallazgo de la #294 necesita los dos módulos; `plataforma/archivos` expone los datos (T1-283) y `modulos/bienes` los consume (T1-285). T1-284 y T1-285 son del mismo módulo y tocan el mismo archivo de test; no dependen entre sí, pero conviene tomarlas en serie.
- El hallazgo de la corrida trabada (#294) es bajo y no es de seguridad ni de plazos: va a la sección e, no a T1-285.
- La fila de `max_connections` es deuda (sección e) y además archivo de control (sección c): la #295 ya no la necesita (cierra sus bases en `afterEach`), así que no frena integraciones y no vuelve a la etapa.
- **Decisión de la #297:** la #297 se integró (`27985e0`) con el head `c3b077c`, que no cumple ninguna de las cuatro condiciones ni suma la nota del ADR 0019. El trabajo que las hacía (`c3b077c..8ca700a` en `tarea/T1-278`) quedó fuera de la integración. T1-286 lo trae, suma la fusión al llegar al tope y el `23514` como transitorio, y su PR es la de la rama `tarea/T1-286`. Las filas de `decisiones.md` y del handoff dicen que la decisión no está cumplida hasta que se integre T1-286. Lo señaló la revisión independiente de esta PR.
- **Política IAM:** T1-283, si lee la retención con `GetObjectRetention`, necesita `s3:GetObjectRetention` para el rol que concilia las fotos (el worker); se sumó a la fila «Política IAM» de la sección c del handoff.
- **Revisión de esta PR (#298), 2026-12-14:** (1, medio) T1-285 medía la retención desde `registrada_en` de bienes contra `bloqueadoHasta` del almacén, con relojes distintos: una foto legítima podía quedar `fallida` para siempre y rompía el test «pasa a guardada». Ahora se mide desde el `LastModified` de S3 (`modificadoEn`, que T1-283 suma a `ArchivoConsultado`) con una tolerancia con nombre (`TOLERANCIA_DE_LA_RETENCION_MS`, 10 min, justificada en T1-285), y el test de la línea 195 pasa sin cambiar sus asserts. (2, bajo) el porqué del `23514` transitorio en T1-286 es el reloj de la base que retrocede tras un failover (trigger de `0004-limites-del-registro.sql`), no un desfase entre la API y la base; los permanentes de `23514` (`acotar()`) los corta antes el `ErrorDeDominio` de `auditar()`, y un `23514` persistente queda en la cola y en el log, acotado por el tope. (3) T1-286 dice que el fusionado lleva el `evaluadoEn` del último cambio (`fusion.hasta`, `9e2bd53`).
- No toca código, archivos de control ni `docs/fuentes/`.
