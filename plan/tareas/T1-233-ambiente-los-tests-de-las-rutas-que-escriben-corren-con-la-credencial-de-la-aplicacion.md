---
id: T1-233
titulo: Ambiente: los tests de las rutas que escriben corren con la credencial de la aplicación (crm_app)
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-227, T1-230]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Tests de rutas con la credencial de la aplicación»), a partir del crítico confirmado en la revisión de la PR #236 (T1-61): `crm_app` no tenía USAGE ni privilegios en `eventos`, así que en producción fallaba toda escritura que publica al outbox (lo cierra T1-227). Ningún test lo vio porque los de rutas atienden con la credencial dueña de la base de prueba.

En `modulos/ambiente`, `prepararEntorno` (`src/entorno.test-utils.ts`, línea 123 (`crearDb<TablasDeAmbiente>(base.pool)`)) arma el plugin con la conexión del rol administrador de `DATABASE_URL`, que es dueño de todo: las 44 rutas que escriben (`src/http/` (`documentos.ts` 7, `residuos.ts` 8, `index.ts` 6, `inspecciones.ts` 6, `incidentes.ts` 4, `pasivosDetectados.ts` 4, `pedidos.ts` 4, `remediaciones.ts` 3 y `presentaciones.ts` 2)) publican en el outbox y auditan sin que ningún test pruebe que la API, que atiende como `crm_app` (ADR 0011; `apps/api/src/arranque.ts`, líneas 4 a 7), puede hacerlo. Lo que `crm_app` puede en el esquema del módulo ya lo prueban sus tests de `src/db/` con `base.poolApp`, pero solo con SQL directo, no por las rutas. Otros esquemas que tocan estas rutas: `red` (`src/aplicacion/comun.ts`, líneas 87, 97, 118, 347 y 357: `red.ramales`, `red.lineas` y `kmACoordenada`: T1-230); el almacén de archivos no es de la base.

## Criterio de aceptación

- `prepararEntorno` le pasa al plugin y a los casos de uso la conexión de la aplicación (`base.dbApp`, o `crearDb(base.poolApp)`; `plataforma/db/src/pruebas.ts`) sobre una base migrada como `crm_migrador` (`base.migrar()`), no la dueña. La siembra de datos que la aplicación no escribe (líneas y ramales de la red, catálogos, fixtures) y las inspecciones de lo que la aplicación no puede leer (`eventos.outbox`, la auditoría) siguen con la credencial dueña, expuesta aparte en el entorno (por ejemplo `dbDuena`), con un comentario que diga por qué.
- **Al menos un test de punta a punta por cada ruta que escribe** corre con la credencial de la aplicación: el pedido HTTP llega a la ruta, el caso de uso escribe, audita y publica en la misma transacción, y el test comprueba con la credencial dueña la fila del módulo, el registro de auditoría y el evento en `eventos.outbox`. Si una ruta no tenía ningún test que llegara a escribir, se suma uno con el requisito de la ruta en el título. La lista de rutas y su test va en Notas.
- Los tests existentes de rutas pasan a la credencial de la aplicación **sin cambiar sus asserts** (solo la conexión con la que corren y, si hace falta, la conexión con la que inspeccionan); ninguno se afloja, se saltea ni se borra (`CLAUDE.md`, «Reglas de la casa»).
- Si una ruta falla como `crm_app` por un privilegio que falta en el esquema del módulo, la tarea lo otorga en una migración nueva del módulo con `plataforma.otorgar_a_app` (lo mínimo que la ruta usa) y suma el `42501` de lo que no se otorgó, como los tests de `src/db/`. Si falta un privilegio en otro esquema, no lo toca: la tarea pasa a `bloqueada` y se anota para abrir la tarea de ese módulo.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), 2026-12-09; Notas de T1-61 en `origin/tarea/T1-61` (`ecfcc0e`), «Pendiente fuera de esta tarea» (los tests de rutas usan la credencial dueña «como los demás tests de rutas»).
- REQ-PLA-004 (el evento se publica en la misma transacción que el cambio); ADR 0003 (outbox) y ADR 0011 (roles de base separados).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `modulos/ambiente/src/entorno.test-utils.ts` (línea 123 (`crearDb<TablasDeAmbiente>(base.pool)`)), 15 archivos de test que usan `prepararEntorno`, las rutas de `src/http/` (`documentos.ts` 7, `residuos.ts` 8, `index.ts` 6, `inspecciones.ts` 6, `incidentes.ts` 4, `pasivosDetectados.ts` 4, `pedidos.ts` 4, `remediaciones.ts` 3 y `presentaciones.ts` 2), `plataforma/db/src/pruebas.ts` (`dbApp`, `poolApp`, `urlApp`) y `plataforma/eventos/db/migraciones/0001-eventos.sql` (sin grants); contra `origin/tarea/T1-227` (`5077192`): `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql` (INSERT en `eventos.outbox`).

## Notas

- Creada por T1-229 (2026-12-09). **Humana** porque depende de T1-227 y T1-230 (humanas, sin integrar): T0-30 inst. 9 y ADR 0012 §1 («Ninguna tarea automática puede depender de una con `requiere_humano: true`»; si no se cumple, la tarea pasa a humana). Por su contenido sería automática: cambia con qué credencial corren los tests de rutas, no sus asserts (decisión de T1-228), y `modulos/ambiente` no exige humana. Si Lorenzo acepta de forma expresa la excepción (dependencia solo en orden), puede volver a automática con una fila en `plan/decisiones.md`. No se toma hasta que T1-227 y T1-230 estén `hecha` en `desarrollo`: sus tests corren como `crm_app` y fallan sin esas migraciones. Si al pasar a `crm_app` algún assert existente tuviera que cambiar, la tarea pasa a `bloqueada`.
