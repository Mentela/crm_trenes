---
id: T1-237
titulo: STC: los tests de las rutas que escriben corren con la credencial de la aplicación (crm_app)
etapa: 1
modulo: modulos/stc
estado: hecha
depende: [T1-227]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Tests de rutas con la credencial de la aplicación»), a partir del crítico confirmado en la revisión de la PR #236 (T1-61): `crm_app` no tenía USAGE ni privilegios en `eventos`, así que en producción fallaba toda escritura que publica al outbox (lo cierra T1-227). Ningún test lo vio porque los de rutas atienden con la credencial dueña de la base de prueba.

En `modulos/stc`, `prepararEntorno` (`src/entorno.test-utils.ts`, línea 91 (`crearDb<TablasDeStc>(base.pool)`)) arma el plugin con la conexión del rol administrador de `DATABASE_URL`, que es dueño de todo: las 4 rutas que escriben (`src/http/index.ts`) publican en el outbox y auditan sin que ningún test pruebe que la API, que atiende como `crm_app` (ADR 0011; `apps/api/src/arranque.ts`, líneas 4 a 7), puede hacerlo. Lo que `crm_app` puede en el esquema del módulo ya lo prueban sus tests de `src/db/` con `base.poolApp`, pero solo con SQL directo, no por las rutas. Otros esquemas que tocan estas rutas: ninguno más que `eventos` y `auditoria`.

## Criterio de aceptación

- `prepararEntorno` le pasa al plugin y a los casos de uso la conexión de la aplicación (`base.dbApp`, o `crearDb(base.poolApp)`; `plataforma/db/src/pruebas.ts`) sobre una base migrada como `crm_migrador` (`base.migrar()`), no la dueña. La siembra de datos que la aplicación no escribe (líneas y ramales de la red, catálogos, fixtures) y las inspecciones de lo que la aplicación no puede leer (`eventos.outbox`, la auditoría) siguen con la credencial dueña, expuesta aparte en el entorno (por ejemplo `dbDuena`), con un comentario que diga por qué.
- **Al menos un test de punta a punta por cada ruta que escribe** corre con la credencial de la aplicación: el pedido HTTP llega a la ruta, el caso de uso escribe, audita y publica en la misma transacción, y el test comprueba con la credencial dueña la fila del módulo, el registro de auditoría y el evento en `eventos.outbox`. Si una ruta no tenía ningún test que llegara a escribir, se suma uno con el requisito de la ruta en el título. La lista de rutas y su test va en Notas.
- Los tests existentes de rutas pasan a la credencial de la aplicación **sin cambiar sus asserts** (solo la conexión con la que corren y, si hace falta, la conexión con la que inspeccionan); ninguno se afloja, se saltea ni se borra (`CLAUDE.md`, «Reglas de la casa»).
- Si una ruta falla como `crm_app` por un privilegio que falta en el esquema del módulo, la tarea lo otorga en una migración nueva del módulo con `plataforma.otorgar_a_app` (lo mínimo que la ruta usa) y suma el `42501` de lo que no se otorgó, como los tests de `src/db/`. Si falta un privilegio en otro esquema, no lo toca: la tarea pasa a `bloqueada` y se anota para abrir la tarea de ese módulo.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), 2026-12-09; Notas de T1-61 en `origin/tarea/T1-61` (`ecfcc0e`), «Pendiente fuera de esta tarea» (los tests de rutas usan la credencial dueña «como los demás tests de rutas»).
- REQ-PLA-004 (el evento se publica en la misma transacción que el cambio); ADR 0003 (outbox) y ADR 0011 (roles de base separados).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `modulos/stc/src/entorno.test-utils.ts` (línea 91 (`crearDb<TablasDeStc>(base.pool)`)), 3 archivos de test que usan `prepararEntorno`, las rutas de `src/http/index.ts`, `plataforma/db/src/pruebas.ts` (`dbApp`, `poolApp`, `urlApp`) y `plataforma/eventos/db/migraciones/0001-eventos.sql` (sin grants); contra `origin/tarea/T1-227` (`5077192`): `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql` (INSERT en `eventos.outbox`).

## Notas

- Creada por T1-229 (2026-12-09). **Humana** porque STC es siempre humana (`CLAUDE.md`, «Nunca»; ADR 0012: «STC y boletines son todas humanas»). Depende de T1-227 (humana).
- Plan (2026-12-10): (1) test nuevo `src/http/credencialDeLaAplicacion.test.ts` que falla mientras el entorno atiende como la dueña; (2) `prepararEntorno` con `crearDb(base.poolApp)` para el plugin y los casos de uso, y `dbDuena` aparte; (3) pasar a la dueña solo las inspecciones de los tests existentes que crm_app no puede leer; (4) `pnpm verificar`.
- Hecho (2026-12-10):
  - `src/entorno.test-utils.ts`: la base se sigue migrando como `crm_migrador` (`base.migrar`); `db` y `dependencias.db` (plugin y casos de uso) son ahora `crearDb<TablasDeStc>(base.poolApp)` (crm_app, como `apps/api/src/arranque.ts`). Se expone `dbDuena` (`crearDb(base.pool)`) con un comentario que dice por qué existe y que nunca se le pasa al plugin. STC no siembra datos de la red ni catálogos: no hizo falta sembrar nada con la dueña.
  - Tests existentes: ningún assert cambió. Solo `sistemas.test.ts` («la tarea programada del worker…») contaba `eventos.outbox` con `entorno.db`; esa inspección pasa a `entorno.dbDuena` (crm_app no lee el outbox, 42501). Las demás inspecciones ya usaban `entorno.base.pool` (dueña).
  - Ningún privilegio faltó: con T1-227 (`eventos/0002`, INSERT por columna en `eventos.outbox`) y los grants de `stc` (0002, 0003) y `auditoria` (0003), las 4 rutas escriben, auditan y publican como crm_app. No hubo migración nueva.
  - Rutas que escriben y su test de punta a punta como crm_app (`src/http/credencialDeLaAplicacion.test.ts`; cada uno comprueba con la dueña la fila del módulo, el registro de auditoría y el evento en `eventos.outbox`, y que las tres filas tienen el mismo `xmin`, es decir, la misma transacción, REQ-PLA-004). Además siguen corriendo como crm_app los tests previos de cada ruta:
    - `POST /stc/sistemas-conectados` → «REQ-PLA-004: POST /stc/sistemas-conectados como crm_app …»; antes, `sistemas.test.ts` «REQ-STC-002: guarda el sistema, la licencia…».
    - `PATCH /stc/sistemas-conectados/:id` → «REQ-PLA-004: PATCH /stc/sistemas-conectados/:id como crm_app …»; antes, `sistemas.test.ts` «REQ-STC-002: cambiar la licencia queda auditado…».
    - `POST /stc/sistemas-conectados/:id/renovaciones` → «REQ-PLA-004: POST …/renovaciones como crm_app …»; antes, `historial.test.ts` «REQ-STC-002: la renovación cargada un mes antes…».
    - `PATCH /stc/sistemas-conectados/:id/renovaciones/:renovacionId` → «REQ-PLA-004: PATCH …/renovaciones/:renovacionId como crm_app …»; antes, `historial.test.ts` «REQ-STC-002: corregir la renovación queda auditado…».
  - Un test más comprueba que `dependencias.db` atiende como `crm_app` y que no lee `eventos.outbox` (42501), para que el entorno no vuelva a la dueña sin que se note.
  - Efecto lateral: los tests del worker de STC (`avisarVencimientosDeLicencias`, `tareas[0].manejar`) también reciben `entorno.db` y pasan como crm_app. La credencial del worker sigue sin decidir (Notas de T1-227: ADR pendiente); esto no la decide, solo muestra que la tarea de avisos de STC no necesita más que lo que ya tiene crm_app.
  - Patrón nuevo anotado en `docs/arquitectura.md` (ejemplo: `entorno.test-utils.ts` y `credencialDeLaAplicacion.test.ts`). REQ-PLA-004 ya estaba `hecho`: no cambia.
  - Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad ok; 422 archivos, 4263 tests). Revisión: no había herramienta de subagentes en la sesión; se hizo la revisión con el rol de `revisor-codigo` en el mismo contexto, sin hallazgos críticos ni altos.
