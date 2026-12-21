---
id: T1-261
titulo: API: la exportación completa de punta a punta con el worker como crm_worker y la API como crm_app, y cierre de REQ-PLA-011
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-61, T1-249]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cierre de REQ-PLA-011, decidido por la sesión de revisión del 2026-12-10 por delegación de Lorenzo al cerrar la revisión de la PR #236 (T1-61, opción b): T1-61 queda `hecha` por su parte de API y su viñeta de cierre remite acá («Lo cierra T1-261, que repite la prueba de punta a punta con el worker levantado con la credencial de producción», en `origin/tarea/T1-61`).

Hoy `apps/api/src/exportacionDePuntaAPunta.test.ts` (en `origin/tarea/T1-61`, `ff8e171`) levanta el worker con `DATABASE_URL: base.url`, la URL dueña de la base de prueba (línea 109), y su comentario (líneas 98 a 104) dice que eso no reproduce producción. Con el [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii) el worker atiende como `crm_worker` con `DATABASE_URL_WORKER` (T1-249), el rol existe en las bases de prueba con su URL en `@crm/db/pruebas` (T1-250) y pg-boss lo instala el migrador (T1-248). Esta tarea corre la misma prueba con el worker como `crm_worker` y la API como `crm_app`, y recién entonces pasa REQ-PLA-011 a `hecho`.

## Criterio de aceptación

- En `apps/api/src/exportacionDePuntaAPunta.test.ts`, `levantarWorker` recibe `DATABASE_URL_WORKER` con la URL de `crm_worker` de `@crm/db/pruebas` (T1-250, `base.urlWorker`) y `DATABASE_URL_EXPORTACION: base.urlExportacion` como hoy (línea 110). El worker **no** recibe `DATABASE_URL` (se borra la línea 109) ni ninguna otra variable con `base.url`: la desestructuración de la línea 53, que hoy quita `DATABASE_URL`, `DATABASE_URL_MIGRACION` y `DATABASE_URL_EXPORTACION` del entorno heredado, quita también `DATABASE_URL_WORKER`, para que una variable del proceso del test no se cuele.
- El worker corre con `NODE_ENV: "production"` (hoy `"development"`, línea 107), así arranca con `migrate: false` sobre el esquema de pg-boss que instaló el migrador (T1-249, T1-248) y con `DATABASE_URL_WORKER` obligatoria. Si la configuración de producción del worker pide variables que el test no puede dar sin tocar otro módulo, se queda en `development` sin `DATABASE_URL` (con `DATABASE_URL_WORKER` el worker no cae en ella, T1-249) y se explica en Notas.
- La API sigue con `crm_app` (`base.dbApp`, `base.poolApp`), como hoy; `base.pool` (dueña) solo prepara datos ajenos a la API (la suscripción con secreto, la cadena alterada) e inspecciona.
- Un test comprueba la premisa: ninguna variable del entorno con el que se levanta el worker contiene la URL dueña (`base.url`) ni la del migrador, y, con el worker arrancado, `pg_stat_activity` de la base muestra al menos una conexión `client backend` con `usename = 'crm_worker'`.
- Los dos tests existentes (`REQ-PLA-011: pedido, aprobación por otra persona, …` en la línea 210 y `REQ-PLA-011: con la cadena de auditoría alterada, …` en la línea 260) pasan con el worker como `crm_worker`, sin cambiar ni aflojar ningún `expect`: el pedido aprobado llega a `listo`, la descarga es solo para quien pidió, el manifiesto lleva la cabeza verificada y no lleva `eventos.suscripciones.secreto`, y con la cadena alterada el pedido queda `fallido`.
- El comentario de las líneas 98 a 104 se reescribe: el worker corre como en producción (`crm_worker`, ADR 0018) y ya no dice que REQ-PLA-011 sigue `en-curso`.
- `plan/requisitos/PLA.md`: REQ-PLA-011 pasa de `Estado: en-curso` (línea 100 en `origin/desarrollo`) a `Estado: hecho`, con al menos un test que lo nombra en el título (los dos de arriba lo nombran).
- `pnpm verificar` pasa.

## Fuentes

- REQ-PLA-011 (`plan/requisitos/PLA.md`, líneas 93 a 100); técnico 9.2.6.
- [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii), «Decisión»; ADR 0011, ADR 0015 y ADR 0016.
- Revisión del 2026-12-10 de la PR #236 (T1-61), cierre por delegación de Lorenzo (opción b).
- Verificado contra `origin/tarea/T1-61` (`ff8e171`): `apps/api/src/exportacionDePuntaAPunta.test.ts` (líneas 53, 98 a 112, 210 y 260) y la tarea T1-61 (criterio «REQ-PLA-011 no se cierra en esta tarea» y primera viñeta de Notas); contra `origin/desarrollo` (`fee385c`): las tareas T1-248, T1-249 y T1-250 y `plan/requisitos/PLA.md`.

## Notas

- Creada por T1-264 (2026-12-10).
- **Módulo `apps/api` y no `modulos/exportacion`:** el único archivo de código que cambia es `apps/api/src/exportacionDePuntaAPunta.test.ts`, que vive en `apps/api` (regla de un módulo por tarea). El worker no se toca: se levanta como proceso aparte con `node --import tsx src/principal.ts`, sin importar `apps/worker`. `plan/requisitos/PLA.md` es del plan.
- **Humana:** depende de T1-61 y T1-249, que lo son, y cierra un requisito con datos personales reservados de toda la concesión (T1-61). T1-249 ya depende de T1-248 y T1-250, así que el esquema de pg-boss instalado por el migrador y `base.urlWorker` llegan con ella.
- Si T1-61 todavía no está integrada cuando se toma, se espera: el archivo de la prueba solo existe en `origin/tarea/T1-61`. Si al integrarse cambian las líneas citadas, valen las equivalentes.
- **Hecho (2026-12-21), contra `origin/desarrollo` (`6c3ea91`), con T1-61 y T1-249 integradas.** Las líneas citadas siguen iguales en desarrollo (desestructuración en la 53, comentario en 98 a 104, `NODE_ENV` en la 107, `DATABASE_URL: base.url` en la 109, tests en 210 y 260). Solo cambió `apps/api/src/exportacionDePuntaAPunta.test.ts`:
  - `levantarWorker` quita también `DATABASE_URL_WORKER` del entorno heredado y guarda el entorno completo con el que lanza el worker.
  - El worker recibe `DATABASE_URL_WORKER: base.urlWorker` y `DATABASE_URL_EXPORTACION: base.urlExportacion`; ya no recibe `DATABASE_URL`.
  - `NODE_ENV: "production"`: la configuración de producción del worker pide además `CONCESION_EMPRESA`, `CONCESION_TOMA_DE_POSESION` y `CONCESION_FIN` (`apps/worker/src/configuracionDeLosModulos.ts`), que el test pasa sin tocar otro módulo (la empresa del test, 2027-03-01T00:00:00-03:00 y 2037-02-28). Arranca con `migrate: false` sobre el esquema de pg-boss que instaló el migrador en `baseMigrada()`, sin migrar.
  - Test nuevo `REQ-PLA-011: el worker se levanta como en producción, como crm_worker y sin la credencial dueña ni la del migrador`: ninguna variable del entorno del worker contiene `base.url` ni `base.urlMigrador`, las únicas credenciales de PostgreSQL que recibe son de `crm_worker` y `crm_exportacion`, y `pg_stat_activity` muestra al menos una conexión `client backend` de `crm_worker`. Rojo con la configuración anterior (`development` con `DATABASE_URL: base.url`), verde con la nueva.
  - Los dos tests existentes pasan sin cambiar ningún `expect`. El comentario de 98 a 104 se reescribió.
  - `plan/requisitos/PLA.md`: REQ-PLA-011 pasa a `Estado: hecho`.
- **Verificación:** `pnpm verificar` en verde con la base `crm_t1_261` (479 archivos, 5303 tests). No hay pantallas: sin e2e.
