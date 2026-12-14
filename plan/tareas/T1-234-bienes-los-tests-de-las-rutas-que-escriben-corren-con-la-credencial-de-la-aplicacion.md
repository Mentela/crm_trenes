---
id: T1-234
titulo: Bienes: los tests de las rutas que escriben corren con la credencial de la aplicación (crm_app)
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-227, T1-230]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Tests de rutas con la credencial de la aplicación»), a partir del crítico confirmado en la revisión de la PR #236 (T1-61): `crm_app` no tenía USAGE ni privilegios en `eventos`, así que en producción fallaba toda escritura que publica al outbox (lo cierra T1-227). Ningún test lo vio porque los de rutas atienden con la credencial dueña de la base de prueba.

En `modulos/bienes`, `prepararEntorno` (`src/entorno.test-utils.ts`, líneas 266 a 277 (`const db = dbAdmin`, con el comentario «los esquemas de la plataforma (red, auditoría, eventos) todavía no otorgan nada a crm_app»)) arma el plugin con la conexión del rol administrador de `DATABASE_URL`, que es dueño de todo: las 18 rutas que escriben (`src/http/index.ts`) publican en el outbox y auditan sin que ningún test pruebe que la API, que atiende como `crm_app` (ADR 0011; `apps/api/src/arranque.ts`, líneas 4 a 7), puede hacerlo. Lo que `crm_app` puede en el esquema del módulo ya lo prueban sus tests de `src/db/` con `base.poolApp`, pero solo con SQL directo, no por las rutas. Otros esquemas que tocan estas rutas: `red` (`src/aplicacion/bienes.ts`, líneas 217 y 244, `ocupaciones.ts`, línea 183, y `anexos.ts`, línea 375: T1-230); el almacén de archivos no es de la base.

## Criterio de aceptación

- `prepararEntorno` le pasa al plugin y a los casos de uso la conexión de la aplicación (`base.dbApp`, o `crearDb(base.poolApp)`; `plataforma/db/src/pruebas.ts`) sobre una base migrada como `crm_migrador` (`base.migrar()`), no la dueña. La siembra de datos que la aplicación no escribe (líneas y ramales de la red, catálogos, fixtures) y las inspecciones de lo que la aplicación no puede leer (`eventos.outbox`, la auditoría) siguen con la credencial dueña, expuesta aparte en el entorno (por ejemplo `dbDuena`), con un comentario que diga por qué.
- **Al menos un test de punta a punta por cada ruta que escribe** corre con la credencial de la aplicación: el pedido HTTP llega a la ruta, el caso de uso escribe, audita y publica en la misma transacción, y el test comprueba con la credencial dueña la fila del módulo, el registro de auditoría y el evento en `eventos.outbox`. Si una ruta no tenía ningún test que llegara a escribir, se suma uno con el requisito de la ruta en el título. La lista de rutas y su test va en Notas.
- Los tests existentes de rutas pasan a la credencial de la aplicación **sin cambiar sus asserts** (solo la conexión con la que corren y, si hace falta, la conexión con la que inspeccionan); ninguno se afloja, se saltea ni se borra (`CLAUDE.md`, «Reglas de la casa»).
- Si una ruta falla como `crm_app` por un privilegio que falta en el esquema del módulo, la tarea lo otorga en una migración nueva del módulo con `plataforma.otorgar_a_app` (lo mínimo que la ruta usa) y suma el `42501` de lo que no se otorgó, como los tests de `src/db/`. Si falta un privilegio en otro esquema, no lo toca: la tarea pasa a `bloqueada` y se anota para abrir la tarea de ese módulo.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), 2026-12-09; Notas de T1-61 en `origin/tarea/T1-61` (`ecfcc0e`), «Pendiente fuera de esta tarea» (los tests de rutas usan la credencial dueña «como los demás tests de rutas»).
- REQ-PLA-004 (el evento se publica en la misma transacción que el cambio); ADR 0003 (outbox) y ADR 0011 (roles de base separados).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `modulos/bienes/src/entorno.test-utils.ts` (líneas 266 a 277 (`const db = dbAdmin`, con el comentario «los esquemas de la plataforma (red, auditoría, eventos) todavía no otorgan nada a crm_app»)), 15 archivos de test que usan `prepararEntorno`, las rutas de `src/http/index.ts`, `plataforma/db/src/pruebas.ts` (`dbApp`, `poolApp`, `urlApp`) y `plataforma/eventos/db/migraciones/0001-eventos.sql` (sin grants); contra `origin/tarea/T1-227` (`5077192`): `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql` (INSERT en `eventos.outbox`).

## Notas

- Creada por T1-229 (2026-12-09). **Humana** porque depende de T1-227 y T1-230 (humanas, sin integrar): T0-30 inst. 9 y ADR 0012 §1 («Ninguna tarea automática puede depender de una con `requiere_humano: true`»; si no se cumple, la tarea pasa a humana). Por su contenido sería automática: cambia con qué credencial corren los tests de rutas, no sus asserts (decisión de T1-228), y `modulos/bienes` no exige humana. Si Lorenzo acepta de forma expresa la excepción (dependencia solo en orden), puede volver a automática con una fila en `plan/decisiones.md`. No se toma hasta que T1-227 y T1-230 estén `hecha` en `desarrollo`: sus tests corren como `crm_app` y fallan sin esas migraciones. Si al pasar a `crm_app` algún assert existente tuviera que cambiar, la tarea pasa a `bloqueada`.
- Plan (2026-12-14, con T1-227 y T1-230 ya `hecha` en `desarrollo`): (1) `prepararEntorno` atiende como `crm_app` (la base ya se migraba como `crm_migrador` con `base.migrar`), con la dueña aparte; (2) correr los tests del módulo y pasar a la dueña solo lo que `crm_app` no puede; (3) un test nuevo de punta a punta por cada una de las 18 rutas que escriben y publican; (4) `pnpm verificar`.
- Hecha (2026-12-14):
  - `src/entorno.test-utils.ts`: `db` y `dependencias.db` (plugin y casos de uso) son `crearDb(base.poolApp)` (crm_app, como `apps/api/src/arranque.ts`). La conexión dueña ya existía como `dbAdmin` (`base.pool`): se mantiene el nombre (la usan unas cien inspecciones de los tests) y su comentario dice ahora por qué existe: siembra la red (líneas y ramales, que escribe su módulo y `crm_app` solo lee) e inspecciona el outbox y la auditoría. Nunca se le pasa al plugin.
  - Al pasar a `crm_app` no falló ningún test: las inspecciones de `eventos.outbox` y `auditoria.registro` ya iban con `dbAdmin`. Ningún assert cambió; ninguno se aflojó, salteó ni borró. Los tests de las tareas del worker que reciben `entorno.db` (`avisarInformeConjunto`, `conciliarFotosPendientes`, `conciliarPdfsDelActa`) también corren ahora como `crm_app` y pasan (en producción el worker corre como `crm_worker`, miembro de `crm_app`: ADR 0018).
  - No faltó ningún privilegio: con las migraciones de `bienes` (`otorgar_a_app`), `red` (0003, T1-230), `auditoria` y `eventos` (0002, T1-227) las 18 rutas escriben, auditan y publican como `crm_app`. Sin migración nueva ni `42501` nuevo.
  - Test nuevo `src/http/credencialDeLaAplicacion.test.ts`: uno que comprueba que `dependencias.db` atiende como `crm_app` y no lee `eventos.outbox` (42501), para que volver a la dueña rompa un test (se probó: con la dueña falla), y uno por ruta que escribe, en orden como un recorrido. Cada uno pide por HTTP y, con la dueña, comprueba que el evento de la ruta está en `eventos.outbox`, que en su misma transacción (`xmin`) está el registro de auditoría del recurso con el actor y una fila de la tabla del módulo, y que ningún evento nuevo salió sin auditoría en su transacción (REQ-PLA-004). Las rutas que cargan archivos registran antes la intención de carga en otra transacción (sin evento, ADR 0017); por eso se compara la transacción del evento y no todas. Rutas y su test (título «REQ-PLA-004, REQ-BIE-…: <método> <ruta> … en una sola transacción»):
    - `POST /bienes/inventario` y `PATCH /bienes/inventario/:id` (`bienes`, `versiones_bien`).
    - `POST /bienes/importaciones` (`bienes`; en Urquiza, para no trabar el cierre del informe de Belgrano).
    - `POST` y `PATCH /bienes/relevamientos[/:id]` (`relevamientos`).
    - `POST` y `PATCH /bienes/ocupaciones[/:id]` (`ocupaciones`; lee `red`).
    - `POST /bienes/observaciones` con una foto y `POST /bienes/observaciones/:id/fotos` (`observaciones`, `fotos_de_observacion`; MinIO real).
    - `POST /bienes/informes-conjuntos` (`informes_conjuntos`, con el rol reservado).
    - `POST /bienes/inventarios-iniciales`, `…/:id/acta` y `…/:id/comunicaciones` (`inventarios_iniciales`, `actas_de_inventario_inicial`, `comunicaciones_de_la_huella`).
    - `POST` y `PATCH /bienes/reclamos[/:id]` (`reclamos_de_la_ac`).
    - `POST /bienes/reclamos/:id/constatacion`, `…/constatacion/confirmacion` (otra persona) y `…/constatacion/comunicaciones` (`constataciones_de_reclamo`, `confirmaciones_de_constatacion`, `comunicaciones_de_constatacion`).
    - Fuera de la lista porque no publican: las lecturas auditadas (`POST …/ocupaciones/:id/ocupante/lecturas`, `POST …/informes-conjuntos/:id/documento`, `POST …/inventarios-iniciales/:id/verificacion`, `POST …/reclamos/:id/verificacion`) y `PATCH`/`DELETE …/constatacion` (siempre 422). Igual corren como `crm_app` en sus tests de siempre.
  - REQ-PLA-004 ya estaba `hecho`: no cambia. El patrón ya está en `docs/arquitectura.md` (T1-237): no se agrega nada.
  - Verificación: `pnpm verificar` en verde (límites ok; trazabilidad ok, 277 requisitos; 454 archivos, 4784 tests). Revisión: no hubo herramienta de subagentes en la sesión; se hizo con el rol de `revisor-codigo` sobre el diff en el mismo contexto, sin hallazgos críticos ni altos.
