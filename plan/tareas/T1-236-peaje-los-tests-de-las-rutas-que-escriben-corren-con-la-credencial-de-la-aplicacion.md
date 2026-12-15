---
id: T1-236
titulo: Peaje: los tests de las rutas que escriben corren con la credencial de la aplicación (crm_app)
etapa: 1
modulo: modulos/peaje
estado: hecha
depende: [T1-227, T1-230]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Tests de rutas con la credencial de la aplicación»), a partir del crítico confirmado en la revisión de la PR #236 (T1-61): `crm_app` no tenía USAGE ni privilegios en `eventos`, así que en producción fallaba toda escritura que publica al outbox (lo cierra T1-227). Ningún test lo vio porque los de rutas atienden con la credencial dueña de la base de prueba.

En `modulos/peaje`, `prepararEntorno` (`src/entorno.test-utils.ts`, línea 88 (`crearDb<TablasDePeaje>(base.pool)`)) arma el plugin con la conexión del rol administrador de `DATABASE_URL`, que es dueño de todo: las 1 rutas que escriben (`src/http/index.ts`) publican en el outbox y auditan sin que ningún test pruebe que la API, que atiende como `crm_app` (ADR 0011; `apps/api/src/arranque.ts`, líneas 4 a 7), puede hacerlo. Lo que `crm_app` puede en el esquema del módulo ya lo prueban sus tests de `src/db/` con `base.poolApp`, pero solo con SQL directo, no por las rutas. Otros esquemas que tocan estas rutas: `red` (`src/aplicacion/peajeMaximo.ts`, línea 111, lee `red.ramales`: T1-230).

## Criterio de aceptación

- `prepararEntorno` le pasa al plugin y a los casos de uso la conexión de la aplicación (`base.dbApp`, o `crearDb(base.poolApp)`; `plataforma/db/src/pruebas.ts`) sobre una base migrada como `crm_migrador` (`base.migrar()`), no la dueña. La siembra de datos que la aplicación no escribe (líneas y ramales de la red, catálogos, fixtures) y las inspecciones de lo que la aplicación no puede leer (`eventos.outbox`, la auditoría) siguen con la credencial dueña, expuesta aparte en el entorno (por ejemplo `dbDuena`), con un comentario que diga por qué.
- **Al menos un test de punta a punta por cada ruta que escribe** corre con la credencial de la aplicación: el pedido HTTP llega a la ruta, el caso de uso escribe, audita y publica en la misma transacción, y el test comprueba con la credencial dueña la fila del módulo, el registro de auditoría y el evento en `eventos.outbox`. Si una ruta no tenía ningún test que llegara a escribir, se suma uno con el requisito de la ruta en el título. La lista de rutas y su test va en Notas.
- Los tests existentes de rutas pasan a la credencial de la aplicación **sin cambiar sus asserts** (solo la conexión con la que corren y, si hace falta, la conexión con la que inspeccionan); ninguno se afloja, se saltea ni se borra (`CLAUDE.md`, «Reglas de la casa»).
- Si una ruta falla como `crm_app` por un privilegio que falta en el esquema del módulo, la tarea lo otorga en una migración nueva del módulo con `plataforma.otorgar_a_app` (lo mínimo que la ruta usa) y suma el `42501` de lo que no se otorgó, como los tests de `src/db/`. Si falta un privilegio en otro esquema, no lo toca: la tarea pasa a `bloqueada` y se anota para abrir la tarea de ese módulo.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), 2026-12-09; Notas de T1-61 en `origin/tarea/T1-61` (`ecfcc0e`), «Pendiente fuera de esta tarea» (los tests de rutas usan la credencial dueña «como los demás tests de rutas»).
- REQ-PLA-004 (el evento se publica en la misma transacción que el cambio); ADR 0003 (outbox) y ADR 0011 (roles de base separados).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `modulos/peaje/src/entorno.test-utils.ts` (línea 88 (`crearDb<TablasDePeaje>(base.pool)`)), 1 archivos de test que usan `prepararEntorno`, las rutas de `src/http/index.ts`, `plataforma/db/src/pruebas.ts` (`dbApp`, `poolApp`, `urlApp`) y `plataforma/eventos/db/migraciones/0001-eventos.sql` (sin grants); contra `origin/tarea/T1-227` (`5077192`): `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql` (INSERT en `eventos.outbox`).

## Notas

- Creada por T1-229 (2026-12-09). **Humana** porque depende de T1-227 y T1-230 (humanas, sin integrar): T0-30 inst. 9 y ADR 0012 §1 («Ninguna tarea automática puede depender de una con `requiere_humano: true`»; si no se cumple, la tarea pasa a humana). Por su contenido sería automática: cambia con qué credencial corren los tests de rutas, no sus asserts (decisión de T1-228), y `modulos/peaje` no exige humana. Si Lorenzo acepta de forma expresa la excepción (dependencia solo en orden), puede volver a automática con una fila en `plan/decisiones.md`. No se toma hasta que T1-227 y T1-230 estén `hecha` en `desarrollo`: sus tests corren como `crm_app` y fallan sin esas migraciones. Si al pasar a `crm_app` algún assert existente tuviera que cambiar, la tarea pasa a `bloqueada`.
- **Hecha (2026-12-10).** Dependencias verificadas en `origin/desarrollo` (`7c22fb7`): T1-227 y T1-230 en `hecha`.
  - `src/entorno.test-utils.ts`: migra con `base.migrar()` (como `crm_migrador`); el plugin y los casos de uso usan
    `db = crearDb(base.poolApp)` (`crm_app`); la siembra de la red (líneas y ramales, que `crm_app` solo lee) y la
    inspección del outbox y la auditoría van por `dbDuena = crearDb(base.pool)`, con comentario del porqué. Patrón
    igual al de T1-239 (`modulos/trafico/src/entorno.test-utils.ts`).
  - Rutas que escriben y su test con `crm_app` (`src/http/peajeMaximo.test.ts`):
    - `POST /peaje/peaje-maximo`: «REQ-PLA-004: registrar un valor de tramo escribe la fila, la audita y publica el
      evento en la misma transacción» (nuevo; un valor `ramal_c14`, que además lee `red.ramales`), más
      «REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base». Los tests
      REQ-PEA-001 que ya escribían (adjudicación, recomposición, incremento de tramo, concurrencia) corren ahora
      también como `crm_app`.
  - Tests existentes: ningún assert cambió; solo `eventos()` y `auditados()` inspeccionan con `entorno.dbDuena`
    (`crm_app` no lee `eventos.outbox`). Las lecturas de `peaje.valores_peaje_maximo` siguen con `entorno.db`
    (`crm_app` tiene `select`).
  - Sin migraciones nuevas: no faltó ningún privilegio en `peaje`, `red`, `auditoria` ni `eventos`.
  - REQ-PLA-004 ya estaba `Estado: hecho`; no se tocó `plan/requisitos/`.
  - Verificación: `pnpm verificar` en verde (433 archivos, 4411 tests). Sin pantallas, sin e2e.
  - Revisión: hecha en línea con el rol de `revisor-codigo` (esta sesión no tiene herramienta de subagentes), sin
    hallazgos; no se registró con `marcar-revision.mjs`.
  - La tarea sigue con `requiere_humano: true` en el frontmatter (no se cambió esa clave).
