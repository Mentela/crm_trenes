---
id: T1-304
titulo: Bienes: las tareas del worker se prueban con la credencial del worker (crm_worker) y la lista de rutas que escriben no se desactualiza
etapa: 1
modulo: modulos/bienes
estado: lista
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
