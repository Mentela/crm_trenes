---
id: T1-304
titulo: Bienes: las tareas del worker se prueban con la credencial del worker (crm_worker) y la lista de rutas que escriben no se desactualiza
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-234]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #310 ([T1-234](T1-234-bienes-los-tests-de-las-rutas-que-escriben-corren-con-la-credencial-de-la-aplicacion.md), integrada en `desarrollo` como `810ea20`). T1-234 pasó los tests de las rutas de `modulos/bienes` a `crm_app`, pero quedaron tres huecos:

1. **Las tareas del worker** de `src/worker.ts` (`RELOJ_DEL_INFORME_CONJUNTO` de `crearTareasDeBienes`, que llama a `avisarInformeConjunto`; `CONCILIAR_FOTOS` de `crearTareaDeConciliarFotos`; `CONCILIAR_PDFS_DEL_ACTA` de `crearTareaDeConciliarPdfsDelActa`) se prueban llamando al caso de uso con `entorno.db`, que desde T1-234 es `crm_app`. En producción el worker corre como **`crm_worker`** (ADR 0018: miembro de `crm_app` con `inherit true, set false`, `DATABASE_URL_WORKER`), no como `crm_app`. Nada prueba la tarea programada (su `manejar`) con la credencial con la que corre.
2. **Nit:** la lista de las 18 rutas que escriben de `src/http/credencialDeLaAplicacion.test.ts` está escrita a mano. Una ruta nueva que escribe en `src/http/index.ts` y no se suma a la lista no rompe nada.
3. **Nit:** el centinela «REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base» comprueba `entorno.dependencias.db`, no la conexión con la que atiende el plugin registrado: si el entorno le pasara al plugin otra conexión, el centinela seguiría pasando.

## Criterio de aceptación

- **Tareas del worker con `crm_worker`:** un test por cada una de las tres tareas, con `REQ-PLA-004` y el requisito de la tarea en el título (REQ-BIE-003 para el reloj del informe conjunto, REQ-BIE-005 para la conciliación de fotos, REQ-BIE-006 para la de los PDF del acta), que llama a su `manejar({ db })` con una conexión abierta con `base.urlWorker` (`crm_worker`), no con `crm_app` ni con la dueña, y comprueba con la dueña lo que la tarea escribe, audita y publica (el mismo efecto que ya prueban sus tests con `entorno.db`). Un test comprueba que esa conexión es `crm_worker` (`select current_user`).
- Si una tarea falla como `crm_worker` por un privilegio que falta en `bienes`, la tarea lo otorga en una migración nueva del módulo con lo mínimo y suma el `42501` de lo que no se otorgó, como en T1-234; si falta en otro esquema, la tarea pasa a `bloqueada` y lo anota para abrir la tarea de ese módulo (ADR 0018 lo resuelve en `plataforma/db` y `plataforma/eventos`).
- **Lista de rutas contra `src/http/index.ts`:** un test compara las rutas que escriben registradas por el plugin (las de método `POST`, `PUT`, `PATCH` o `DELETE`, leídas del plugin armado, por ejemplo con un gancho `onRoute` de Fastify) con la lista de rutas cubiertas por `credencialDeLaAplicacion.test.ts` más la lista de excluidas con su motivo (las lecturas auditadas y `PATCH`/`DELETE …/constatacion`, como en las Notas de T1-234). Una ruta que escribe y no está en ninguna de las dos rompe el test, con su método y su ruta en el mensaje.
- **Centinela de la conexión del plugin:** un test prueba la conexión con la que atiende el plugin registrado, no solo `entorno.dependencias.db`: por ejemplo, que una escritura hecha por HTTP la hizo `crm_app` (un trigger de prueba en la base efímera que guarde `current_user`, o un equivalente que la tarea elija y explique). Si el entorno le pasa al plugin la conexión dueña, el test falla (se prueba y se anota en la PR).
- Los tests existentes no cambian títulos ni asserts. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #310 (T1-234), sesión del 2026-12-15: el hallazgo de las tareas del worker (corregido el mismo día: se prueban con `crm_worker`, no con `crm_app`) y dos nits (lista de rutas y centinela).
- ADR 0018 (rol `crm_worker`); ADR 0011; REQ-PLA-004.
- `origin/desarrollo` (`810ea20`, la #310 integrada): `modulos/bienes/src/worker.ts` (`crearTareasDeBienes`, `crearTareaDeConciliarFotos`, `crearTareaDeConciliarPdfsDelActa` y sus nombres), `src/aplicacion/informeConjunto.ts` (`avisarInformeConjunto`), `src/http/informesConjuntos.test.ts` (el test «cerrado el informe, el reloj de los 120 días está cumplido…», que llama al caso de uso con `entorno.db`), `src/http/credencialDeLaAplicacion.test.ts` y `src/http/index.ts`; `plataforma/db/src/pruebas.ts` (`urlWorker`).

## Notas

- Creada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md).
- **Humana:** depende de T1-234, humana (instrucción 9 de T0-30), y la conciliación de los PDF del acta tiene efecto legal (ADR 0017).
- Toca los mismos archivos de test que [T1-285](T1-285-bienes-la-conciliacion-de-fotos-exige-retencion-compliance-y-el-tipo-de-la-intencion.md), [T1-299](T1-299-bienes-la-conciliacion-de-pdf-del-acta-distingue-borrado-huella-distinta-y-subida-tardia.md) y [T1-300](T1-300-bienes-una-foto-ocupada-por-otra-corrida-no-queda-sin-conciliar.md) solo si la tarea suma sus tests ahí; conviene tomarlas en serie (mismo módulo).
- Plan (2026-12-18, base `desarrollo` en `e485420`, con `crm_worker` ya en `plataforma/db` y `plataforma/eventos`; la #380 no hace falta para esto): (1) un archivo de tests nuevo para las tres tareas con `base.urlWorker`; (2) uno para la lista de rutas que escriben, leída del plugin con `onRoute`; (3) uno para el centinela con un trigger de prueba; (4) sin tocar los archivos de la #367 (`http/index.ts`, `entorno.test-utils.ts`, etc.) ni los de T1-294 y T1-307: la lista se deriva del plugin armado y de los títulos de `credencialDeLaAplicacion.test.ts`, sin editarlos.
- Hecha (2026-12-18):
  - `src/credencialDelWorker.test.ts` (nuevo): abre un pool con `entorno.base.urlWorker` y le pasa a `manejar({ db })` un `crearDb<object>` sobre él, como `apps/worker`. Un test comprueba `current_user` y `session_user` = `crm_worker` y que `set role crm_app` da `42501` (miembro sin SET, ADR 0018). Uno por tarea, con la dueña: `RELOJ_DEL_INFORME_CONJUNTO` (REQ-BIE-003) escribe el aviso de Urquiza (Belgrano tiene el informe cerrado), lo audita con su actor y publica `bienes.informe-conjunto-avisado`, todo con el mismo `xmin`; `CONCILIAR_FOTOS` (REQ-BIE-005) pasa a `guardada` una foto `pendiente` (subida cortada, MinIO real), audita `guardar-fotos` y publica `bienes.observacion-ampliada` en la transacción de la foto; `CONCILIAR_PDFS_DEL_ACTA` (REQ-BIE-006) marca `huerfana` una comunicación cuyo PDF llegó y `fallida` una cuyo PDF no llegó, cada una con su auditoría en la misma transacción y sin eventos (la conciliación de PDF no publica, T1-217).
  - Las tres tareas corren como `crm_worker` sin que falte ningún privilegio: sin migración nueva (la 0017 reservada no se usó) ni `42501` nuevo.
  - `src/http/rutasQueEscriben.test.ts` (nuevo): arma el plugin sin base (como `plugin.test.ts`), junta con `onRoute` las rutas POST, PUT, PATCH y DELETE y las compara con las que cubre `credencialDeLaAplicacion.test.ts` (leídas de los títulos «REQ-PLA-004, …: <MÉTODO> <ruta> …») más las excluidas con su motivo (las cuatro lecturas auditadas y `PATCH`/`DELETE …/constatacion`, de las Notas de T1-234). Falla con método y ruta si una que escribe no está en ninguna, si una cubierta o excluida ya no existe, o si la lectura de títulos encuentra menos de 18. Se probó: al quitar una excluida falla con «POST /bienes/reclamos/:id/verificacion».
  - `src/http/conexionDelPlugin.test.ts` (nuevo): con la dueña, solo en la base efímera, una tabla `public.quien_escribe` y un trigger `after insert` en `bienes.bienes` (función `security invoker`) que guarda `current_user`; un `POST /bienes/inventario` por HTTP queda a nombre de `crm_app`. Se probó: cambiando a mano (sin commitear) `entorno.test-utils.ts` para pasarle al plugin `dbAdmin`, el test falla (`crm` en vez de `crm_app`).
  - Los tests existentes no cambiaron. `docs/arquitectura.md`: una línea nueva con el ejemplo (primer uso de tareas probadas como `crm_worker`). REQ-PLA-004 ya estaba `hecho`; REQ-BIE-003 sigue `en-curso` (no depende de esta tarea).
  - Verificación: `pnpm verificar` en verde (lint, tipos, límites ok con 23 paquetes; trazabilidad ok, 277 requisitos; 477 archivos, 5255 tests). Sin pantallas: sin e2e. Revisión: la sesión no tuvo herramienta de subagentes; se hizo con el rol de `revisor-codigo` y `revisor-seguridad` sobre el diff en el mismo contexto (solo tests y documentación; el trigger de prueba vive solo en la base efímera), sin hallazgos críticos ni altos.
