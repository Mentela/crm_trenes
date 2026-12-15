---
id: T1-229
titulo: Plan: permisos de crm_app en red e informes, tests con la credencial de la aplicación y seguimientos de 237 y 246
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan los pedidos de la sesión de revisión del 2026-12-09, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»), a partir de las revisiones de las PR #236 (T1-61), #237 (T1-91) y #246 (T1-198) y de un test inestable del worker. No toca código.

## Criterio de aceptación

- **Esquemas de la plataforma sin permisos para `crm_app`** (el mismo hueco que T1-227 cierra en `eventos`): T1-230 (`plataforma/red`, humana, prioridad alta: USAGE y SELECT en las siete tablas, nada más) y T1-231 (`plataforma/informes`, humana, prioridad alta: SELECT e INSERT en `informes.emitidos`, nada más), cada una con un test que opera con la credencial de la aplicación y otro que comprueba en el catálogo que no tiene de más. T1-143 deja su punto del grant (pasa a T1-231) y suma T1-231 y T1-227 a `depende`.
- **Tests de rutas con la credencial dueña** (los que taparon el crítico): una tarea por módulo con rutas que escriben y publican, todas con `depende` en T1-227: T1-232 (`acceso`), T1-233 (`ambiente`), T1-234 (`bienes`), T1-235 (`exportacion`), T1-236 (`peaje`), T1-237 (`stc`), T1-238 (`sucesos`) y T1-239 (`trafico`), todas humanas.
- T1-240 (`modulos/sucesos`, humana, depende de T1-91): la planilla /04 exige el cargo `jefe_up`, lo audita y la SPEC deja de citar el ADR 0013 como «Propuesta».
- T1-241 (`modulos/red-ferroviaria`, automática, depende de T1-198): orden de bloqueo por id junto al `for update` y test de dos conexiones en orden inverso sin `40P01`.
- T1-242 (`apps/worker`, automática): el conteo de conexiones de `worker.test.ts` no cuenta procesos de fondo del servidor, sin tocar los `expect`.
- `plan/decisiones.md`: seis filas del 2026-12-09 en «Aceptadas por delegación».
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-09 de las PR #236 (T1-61), #237 (T1-91) y #246 (T1-198); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`a43ebf2`), `origin/tarea/T1-227` (`5077192`), `origin/tarea/T1-61` (`ecfcc0e`), `origin/tarea/T1-91` (`4e4c4ac`) y `origin/tarea/T1-198` (`a98c9c7`); las citas de cada tarea nueva dicen qué archivo y qué líneas.

## Notas

- Creada el 2026-12-09; `hecha` al integrarse.
- **Revisión de los esquemas de la plataforma** (A1): de los paquetes con migraciones, `auditoria` otorga (T0-42, `hecha`) y `eventos` lo hace T1-227 (PR #249, sin integrar; prioridad máxima, no se toca su archivo). `red` (`plataforma/red/db/migraciones/0001` y `0002`) e `informes` (`plataforma/informes/db/migraciones/0001`) no otorgan nada a `crm_app` y la API los usa: de ahí T1-230 y T1-231. El esquema de módulo `red_ferroviaria` está bien: sus 35 tablas tienen `otorgar_a_app` en sus migraciones y no usa secuencias `serial`.
- **Ya cubierto, sin duplicar:**
  - **`informes`:** T1-143 ya pedía el grant, pero detrás de T1-144 y T1-141 (ninguna integrada). Se mueve a T1-231 en vez de duplicarlo, y se ajusta T1-143.
  - **`red`:** solo lo anotaba T1-02 en sus Notas, sin tarea. De ahí T1-230.
  - **`apps/api`:** las pruebas de la exportación (`exportacion.test.ts` y `exportacionDePuntaAPunta.test.ts`, en `origin/tarea/T1-61`) pasan a la credencial de la aplicación en T1-61, que quedó `bloqueada` por T1-227 con ese criterio en sus Notas. Los demás tests de `apps/api` no llegan a escribir por una ruta (`identidad.test.ts` solo espera un 403). Sin tarea nueva.
  - **Planilla /04 con `jefe_up`:** ninguna tarea lo cubría (T1-31 `hecha` la creó con el rol de base; T1-91 cubre solo el expediente). De ahí T1-240.
  - **Deadlock de la desafectación y conteo del worker:** ninguna tarea los cubría. De ahí T1-241 y T1-242.
- **Sin tarea, con motivo:** `modulos/red-ferroviaria` no tiene rutas que escriban (`src/http/index.ts` monta solo `GET`), así que no entra en las tareas de tests de rutas; sus lecturas como `crm_app` dependen de T1-230. `apps/worker` publica en sus tests con la credencial dueña porque el despachador todavía no puede correr como `crm_app` (pg-boss y el `update` del outbox: Notas de T0-41 y de T1-227); sus permisos son otra tarea, que no se pidió acá.
- **Humanas y automáticas:** T1-230 y T1-231 son humanas (permisos de base, ADR 0011, como T1-227). Las ocho tareas de tests de rutas son humanas: dependen de humanas sin integrar (T1-227 y, según el módulo, T1-230 o T1-231), y T0-30 inst. 9 y ADR 0012 §1 no admiten que una automática dependa de una humana (corrección de la revisión de esta PR: no se aplica la excepción «solo en orden» sin aprobación expresa de Lorenzo); exportación y STC lo serían además por su módulo (ADR 0015 y 0016; ADR 0012). Ninguna cambia asserts existentes (decisión de T1-228); si alguna lo necesitara, pasa a `bloqueada`. T1-240 es humana (firma con efecto legal y depende de T1-91, humana). T1-241 depende de T1-198, automática. T1-242 es automática porque cambia el filtro de la consulta auxiliar y no el `expect`.
- **Citas corregidas al verificar:** `firmarPlanillaDeCostos` está en la línea 462 de `danos.ts` en `origin/tarea/T1-91` (461 en `origin/desarrollo`), no en la 472. La SPEC de sucesos cita el ADR 0013 como «Propuesta» en dos lugares (la /04 y la validación de Seguridad Operacional de un aviso); el ADR está Aceptado. El deadlock de T1-198 no se reproduce hoy entre dos pedidos, porque `validarPedidoDeDesafectacion` ya ordena los ids; T1-241 lo fija donde se bloquea.
- Notas para Lorenzo, sin tarea (archivos de control): el job `verificar` de `.github/workflows/ci.yml` tiene `timeout-minutes: 20` y la suite ya pasa los 20 minutos en local (421 archivos); varias PR fallan en CI con verde local, posiblemente por eso.
- No toca código, archivos de control ni `docs/fuentes/`.
