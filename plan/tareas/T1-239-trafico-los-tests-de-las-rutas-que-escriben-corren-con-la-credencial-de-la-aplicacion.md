---
id: T1-239
titulo: Tráfico: los tests de las rutas que escriben corren con la credencial de la aplicación (crm_app)
etapa: 1
modulo: modulos/trafico
estado: hecha
depende: [T1-227]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Tests de rutas con la credencial de la aplicación»), a partir del crítico confirmado en la revisión de la PR #236 (T1-61): `crm_app` no tenía USAGE ni privilegios en `eventos`, así que en producción fallaba toda escritura que publica al outbox (lo cierra T1-227). Ningún test lo vio porque los de rutas atienden con la credencial dueña de la base de prueba.

En `modulos/trafico`, `prepararEntorno` (`src/entorno.test-utils.ts`, línea 107 (`crearDb<TablasDeTrafico>(base.pool)`)) arma el plugin con la conexión del rol administrador de `DATABASE_URL`, que es dueño de todo: las 3 rutas que escriben (`src/http/index.ts`) publican en el outbox y auditan sin que ningún test pruebe que la API, que atiende como `crm_app` (ADR 0011; `apps/api/src/arranque.ts`, líneas 4 a 7), puede hacerlo. Lo que `crm_app` puede en el esquema del módulo ya lo prueban sus tests de `src/db/` con `base.poolApp`, pero solo con SQL directo, no por las rutas. Otros esquemas que tocan estas rutas: ninguno más que `eventos` y `auditoria`.

## Criterio de aceptación

- `prepararEntorno` le pasa al plugin y a los casos de uso la conexión de la aplicación (`base.dbApp`, o `crearDb(base.poolApp)`; `plataforma/db/src/pruebas.ts`) sobre una base migrada como `crm_migrador` (`base.migrar()`), no la dueña. La siembra de datos que la aplicación no escribe (líneas y ramales de la red, catálogos, fixtures) y las inspecciones de lo que la aplicación no puede leer (`eventos.outbox`, la auditoría) siguen con la credencial dueña, expuesta aparte en el entorno (por ejemplo `dbDuena`), con un comentario que diga por qué.
- **Al menos un test de punta a punta por cada ruta que escribe** corre con la credencial de la aplicación: el pedido HTTP llega a la ruta, el caso de uso escribe, audita y publica en la misma transacción, y el test comprueba con la credencial dueña la fila del módulo, el registro de auditoría y el evento en `eventos.outbox`. Si una ruta no tenía ningún test que llegara a escribir, se suma uno con el requisito de la ruta en el título. La lista de rutas y su test va en Notas.
- Los tests existentes de rutas pasan a la credencial de la aplicación **sin cambiar sus asserts** (solo la conexión con la que corren y, si hace falta, la conexión con la que inspeccionan); ninguno se afloja, se saltea ni se borra (`CLAUDE.md`, «Reglas de la casa»).
- Si una ruta falla como `crm_app` por un privilegio que falta en el esquema del módulo, la tarea lo otorga en una migración nueva del módulo con `plataforma.otorgar_a_app` (lo mínimo que la ruta usa) y suma el `42501` de lo que no se otorgó, como los tests de `src/db/`. Si falta un privilegio en otro esquema, no lo toca: la tarea pasa a `bloqueada` y se anota para abrir la tarea de ese módulo.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), 2026-12-09; Notas de T1-61 en `origin/tarea/T1-61` (`ecfcc0e`), «Pendiente fuera de esta tarea» (los tests de rutas usan la credencial dueña «como los demás tests de rutas»).
- REQ-PLA-004 (el evento se publica en la misma transacción que el cambio); ADR 0003 (outbox) y ADR 0011 (roles de base separados).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `modulos/trafico/src/entorno.test-utils.ts` (línea 107 (`crearDb<TablasDeTrafico>(base.pool)`)), 2 archivos de test que usan `prepararEntorno`, las rutas de `src/http/index.ts`, `plataforma/db/src/pruebas.ts` (`dbApp`, `poolApp`, `urlApp`) y `plataforma/eventos/db/migraciones/0001-eventos.sql` (sin grants); contra `origin/tarea/T1-227` (`5077192`): `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql` (INSERT en `eventos.outbox`).

## Notas

- Creada por T1-229 (2026-12-09). **Humana** porque depende de T1-227 (humana, sin integrar): T0-30 inst. 9 y ADR 0012 §1 («Ninguna tarea automática puede depender de una con `requiere_humano: true`»; si no se cumple, la tarea pasa a humana). Por su contenido sería automática: cambia con qué credencial corren los tests de rutas, no sus asserts (decisión de T1-228), y `modulos/trafico` no exige humana. Si Lorenzo acepta de forma expresa la excepción (dependencia solo en orden), puede volver a automática con una fila en `plan/decisiones.md`. No se toma hasta que T1-227 estén `hecha` en `desarrollo`: sus tests corren como `crm_app` y fallan sin esas migraciones. Si al pasar a `crm_app` algún assert existente tuviera que cambiar, la tarea pasa a `bloqueada`.
- Hecha (2026-12-10). Plan: (1) tests nuevos de REQ-PLA-004 que fallan con la credencial dueña; (2) `prepararEntorno` migra como `crm_migrador` y atiende como `crm_app`; (3) las inspecciones del outbox y la auditoría pasan a la dueña; (4) `pnpm verificar`.
- `src/entorno.test-utils.ts`: `base.migrar(fuentes)` en vez de `migrar(base.pool, …)`; `db` (el del plugin y de `dependencias`) es `crearDb(base.poolApp)`; `dbDuena` (`base.pool`) queda expuesto aparte, con comentario, solo para inspeccionar (el outbox, que `crm_app` no lee, y la auditoría). No hay siembra de datos de red ni catálogos en este módulo.
- Tests existentes sin cambiar asserts: en `src/http/decisiones.test.ts` los ayudantes `eventos` y `auditados`, y en `src/aplicacion/avisos.test.ts` `avisosDe`, inspeccionan con `entorno.dbDuena` (con `crm_app` fallaban con `permission denied for table outbox`). Ningún test se aflojó, salteó ni borró.
- No faltó ningún privilegio: con las migraciones de `trafico` (0002, `otorgar_a_app`), `auditoria` (0003) y `eventos` (0002, de T1-227) las tres rutas escriben, auditan y publican como `crm_app`. Sin migración nueva ni `42501` nuevo.
- Rutas que escriben y su test de punta a punta como `crm_app` (describe «las rutas que escriben corren con la credencial de la aplicación (crm_app)» en `src/http/decisiones.test.ts`, que comprueba con la dueña la fila del módulo, la auditoría y el evento en `eventos.outbox`):
  - `POST /trafico/decisiones-de-sistema` → «REQ-PLA-004: el alta escribe la decisión, la audita y publica el evento en la misma transacción».
  - `PATCH /trafico/decisiones-de-sistema/:id` → «REQ-PLA-004: la edición cambia la decisión, la audita y publica el evento en la misma transacción».
  - `POST /trafico/decisiones-de-sistema/:id/comunicaciones` → «REQ-PLA-004: la comunicación a la AC guarda la comunicación, la audita y publica el evento en la misma transacción».
  - Más «REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base» (`current_user`), para que volver a la credencial dueña rompa un test.
- Los tests de `avisos.test.ts` (caso de uso del worker) también corren como `crm_app` y pasan; el worker de producción todavía no atiende como `crm_app` (T0-41), así que eso no lo prueba de punta a punta.
- REQ-PLA-004 ya estaba `hecho`: no cambia. Patrón nuevo anotado en `docs/arquitectura.md` («Estrategia de tests»).
- Verificación: `pnpm verificar` en verde (421 archivos, 4262 tests). Revisión: no hubo herramienta de subagentes en la sesión; se hizo la revisión del rol `revisor-codigo` sobre el diff a mano (se corrigieron comentarios que decían que `crm_app` no lee la auditoría: tiene SELECT en `auditoria.registro`).
