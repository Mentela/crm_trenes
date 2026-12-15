---
id: T1-232
titulo: Acceso: los tests de las rutas que escriben corren con la credencial de la aplicación (crm_app)
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: [T1-227, T1-230]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Tests de rutas con la credencial de la aplicación»), a partir del crítico confirmado en la revisión de la PR #236 (T1-61): `crm_app` no tenía USAGE ni privilegios en `eventos`, así que en producción fallaba toda escritura que publica al outbox (lo cierra T1-227). Ningún test lo vio porque los de rutas atienden con la credencial dueña de la base de prueba.

En `modulos/acceso`, `prepararEntorno` (`src/entorno.test-utils.ts`, línea 103 (`crearDb<TablasDeAcceso>(base.pool)`)) arma el plugin con la conexión del rol administrador de `DATABASE_URL`, que es dueño de todo: las 12 rutas que escriben (`src/http/index.ts`) publican en el outbox y auditan sin que ningún test pruebe que la API, que atiende como `crm_app` (ADR 0011; `apps/api/src/arranque.ts`, líneas 4 a 7), puede hacerlo. Lo que `crm_app` puede en el esquema del módulo ya lo prueban sus tests de `src/db/` con `base.poolApp`, pero solo con SQL directo, no por las rutas. Otros esquemas que tocan estas rutas: `red` (`src/aplicacion/comun.ts`, línea 74, lee `red.lineas`: T1-230).

## Criterio de aceptación

- `prepararEntorno` le pasa al plugin y a los casos de uso la conexión de la aplicación (`base.dbApp`, o `crearDb(base.poolApp)`; `plataforma/db/src/pruebas.ts`) sobre una base migrada como `crm_migrador` (`base.migrar()`), no la dueña. La siembra de datos que la aplicación no escribe (líneas y ramales de la red, catálogos, fixtures) y las inspecciones de lo que la aplicación no puede leer (`eventos.outbox`, la auditoría) siguen con la credencial dueña, expuesta aparte en el entorno (por ejemplo `dbDuena`), con un comentario que diga por qué.
- **Al menos un test de punta a punta por cada ruta que escribe** corre con la credencial de la aplicación: el pedido HTTP llega a la ruta, el caso de uso escribe, audita y publica en la misma transacción, y el test comprueba con la credencial dueña la fila del módulo, el registro de auditoría y el evento en `eventos.outbox`. Si una ruta no tenía ningún test que llegara a escribir, se suma uno con el requisito de la ruta en el título. La lista de rutas y su test va en Notas.
- Los tests existentes de rutas pasan a la credencial de la aplicación **sin cambiar sus asserts** (solo la conexión con la que corren y, si hace falta, la conexión con la que inspeccionan); ninguno se afloja, se saltea ni se borra (`CLAUDE.md`, «Reglas de la casa»).
- Si una ruta falla como `crm_app` por un privilegio que falta en el esquema del módulo, la tarea lo otorga en una migración nueva del módulo con `plataforma.otorgar_a_app` (lo mínimo que la ruta usa) y suma el `42501` de lo que no se otorgó, como los tests de `src/db/`. Si falta un privilegio en otro esquema, no lo toca: la tarea pasa a `bloqueada` y se anota para abrir la tarea de ese módulo.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), 2026-12-09; Notas de T1-61 en `origin/tarea/T1-61` (`ecfcc0e`), «Pendiente fuera de esta tarea» (los tests de rutas usan la credencial dueña «como los demás tests de rutas»).
- REQ-PLA-004 (el evento se publica en la misma transacción que el cambio); ADR 0003 (outbox) y ADR 0011 (roles de base separados).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `modulos/acceso/src/entorno.test-utils.ts` (línea 103 (`crearDb<TablasDeAcceso>(base.pool)`)), 4 archivos de test que usan `prepararEntorno`, las rutas de `src/http/index.ts`, `plataforma/db/src/pruebas.ts` (`dbApp`, `poolApp`, `urlApp`) y `plataforma/eventos/db/migraciones/0001-eventos.sql` (sin grants); contra `origin/tarea/T1-227` (`5077192`): `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql` (INSERT en `eventos.outbox`).

## Notas

- Creada por T1-229 (2026-12-09). **Humana** porque depende de T1-227 y T1-230 (humanas, sin integrar): T0-30 inst. 9 y ADR 0012 §1 («Ninguna tarea automática puede depender de una con `requiere_humano: true`»; si no se cumple, la tarea pasa a humana). Por su contenido sería automática: cambia con qué credencial corren los tests de rutas, no sus asserts (decisión de T1-228), y `modulos/acceso` no exige humana. Si Lorenzo acepta de forma expresa la excepción (dependencia solo en orden), puede volver a automática con una fila en `plan/decisiones.md`. No se toma hasta que T1-227 y T1-230 estén `hecha` en `desarrollo`: sus tests corren como `crm_app` y fallan sin esas migraciones. Si al pasar a `crm_app` algún assert existente tuviera que cambiar, la tarea pasa a `bloqueada`.
- Plan (2026-12-10): (1) test nuevo `src/http/credencialDeLaAplicacion.test.ts`, que falla mientras el entorno atiende como la dueña; (2) `prepararEntorno` migra con `base.migrar` (crm_migrador), le pasa al plugin y a los casos de uso `crearDb(base.poolApp)` y expone `dbDuena` aparte; (3) pasar a la dueña solo las inspecciones que crm_app no puede leer; (4) `pnpm verificar`. T1-227 y T1-230 ya están `hecha` en `desarrollo`, así que la condición de la nota anterior se cumple.
- Hecho (2026-12-10):
  - `src/entorno.test-utils.ts`: la base se migra como `crm_migrador` (`base.migrar`, antes `migrar(base.pool, …)`); `db` y `dependencias.db` (plugin y casos de uso) son `crearDb<TablasDeAcceso>(base.poolApp)` (crm_app, como `apps/api/src/arranque.ts`). Se expone `dbDuena` (`crearDb(base.pool)`) con un comentario que dice por qué existe y que nunca se le pasa al plugin. La siembra de `red.lineas` (que crm_app solo lee, `red/0003`) pasa a la dueña.
  - Tests existentes: ningún assert cambió. Los ayudantes `eventos` y `auditados` de `acceso.test.ts`, `versiones.test.ts` y `respuesta-de-la-ar.test.ts` leían `eventos.outbox` con `entorno.db` (15 tests fallaban con 42501 como crm_app); esas inspecciones (y las de `auditoria.registro`, que el criterio pide con la dueña) pasan a `entorno.dbDuena`. Los `update acceso.versiones` directos que prueban `acceso.version_inmutable` siguen con `entorno.db` y ahora corren como crm_app: la guarda los rechaza igual (crm_app tiene UPDATE en la tabla, así que el error es el del trigger).
  - Ningún privilegio faltó: con `acceso/0002` y `0003`, `red/0003` (T1-230), `auditoria/0003` y `eventos/0002` (T1-227), las rutas escriben, auditan y publican como crm_app. No hubo migración nueva.
  - Rutas que escriben (12 declaraciones en `src/http/index.ts`; las 4 de versiones se montan para los dos documentos, 16 URL) y su test de punta a punta como crm_app en `src/http/credencialDeLaAplicacion.test.ts`. Cada uno comprueba con la dueña la fila del módulo, el último registro de auditoría (acción y actor) y el evento en `eventos.outbox`, con el mismo `xmin` (una sola transacción, REQ-PLA-004). Además siguen corriendo como crm_app los tests previos de cada ruta:
    - `POST /acceso/operadores` → «REQ-PLA-004: POST /acceso/operadores como crm_app …»; antes, `acceso.test.ts` «REQ-ACC-001: guarda la inscripción en el RNOF…».
    - `POST /acceso/operadores/:id/vinculacion` → «REQ-PLA-004: POST /acceso/operadores/:id/vinculacion …»; antes, «REQ-ACC-001: cada cambio queda en el historial…».
    - `POST /acceso/operadores/:id/confirmacion` → «REQ-PLA-004: POST /acceso/operadores/:id/confirmacion …»; antes, «REQ-ACC-001: la concesionaria inscripta como operador se trata con dos usuarios…».
    - `POST /acceso/solicitudes` y `POST /acceso/solicitudes/:id/aprobacion` → «REQ-PLA-004: POST /acceso/solicitudes y …/:id/aprobacion …»; antes, «REQ-ACC-005: aprobar abre un reloj de 60 días…».
    - `POST /acceso/solicitudes/:id/rechazo` → «REQ-PLA-004: POST /acceso/solicitudes/:id/rechazo …»; antes, «REQ-ACC-001: la solicitud de un operador sin inscripción vigente…».
    - `POST /acceso/convenios` → «REQ-PLA-004: POST /acceso/convenios …»; antes, `versiones.test.ts` «REQ-ACC-005: el convenio solo se registra con una versión existente…».
    - `POST /acceso/convenios/:id/adendas` y `POST /acceso/convenio-modelo/versiones/:id/aprobacion` → «REQ-PLA-004: POST /acceso/convenio-modelo/versiones/:id/aprobacion y /acceso/convenios/:id/adendas …»; antes, «REQ-ACC-003: la adenda al modelo aprobado…».
    - `POST /acceso/procedimiento/versiones`, `…/:id/presentacion` y `…/:id/aprobacion` → «REQ-PLA-004: POST /acceso/procedimiento/versiones, …/:id/presentacion y …/:id/aprobacion …» (el del modelo crea y presenta; su aprobación va con la adenda); antes, «REQ-ACC-002: pasa por borrador, presentado y aprobado…».
    - `POST /acceso/convenio-modelo/versiones` y `…/:id/presentacion` → «REQ-PLA-004: POST /acceso/convenio-modelo/versiones, …»; antes, «REQ-ACC-003: presentar abre un reloj de 15 DH…».
    - `POST /acceso/procedimiento/versiones/:id/respuesta` y `POST /acceso/convenio-modelo/versiones/:id/respuesta` → «REQ-PLA-004: POST …/:id/respuesta como crm_app …» (uno por documento); antes, `respuesta-de-la-ar.test.ts` «REQ-ACC-002: la AR también puede observar el procedimiento…» y «REQ-ACC-003: una observación dentro de los 15 DH…».
  - Un test más comprueba que `dependencias.db` atiende como `crm_app` y que no lee `eventos.outbox` (42501), para que el entorno no vuelva a la dueña sin que se note.
  - El patrón ya estaba en `docs/arquitectura.md` (T1-237 y T1-239): no se agrega nada. REQ-PLA-004 ya estaba `hecho`: no cambia.
  - Revisión: no había herramienta de subagentes en la sesión; se hizo con el rol de `revisor-codigo` en el mismo contexto, sin hallazgos críticos ni altos.
