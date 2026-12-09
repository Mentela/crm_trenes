---
id: T1-243
titulo: Plan: seguimientos de las PR 243, 244, 245, 248 y 249
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan los pedidos de la sesión de revisión del 2026-12-09, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»), sobre las PR #243 (T1-214), #244 (T1-220), #245 (T1-215), #248 (T1-175) y #249 (T1-227): siete tareas nuevas, cinco filas de decisiones y un ADR (0018), escrito en `Propuesta` y aceptado el mismo día por delegación (B + ii). No toca código.

## Criterio de aceptación

- T1-244 (`modulos/sucesos`, humana, depende de T1-214): tests de componente en `src/web/DetalleDelSuceso.test.tsx` que fallan si se saca la `key={ruta}` de `<LecturaReservada>`: el motivo escrito, el error del campo y el de la lectura no pasan a otro suceso.
- T1-245 (`apps/web`, humana, depende de T1-214): axe en los dos estados del paso 6 del journey de datos reservados (sin y con datos reservados visibles) y la lectura de la API de prueba de sucesos con los 400 de esquema de la real.
- T1-246 (`plataforma/db`, humana, depende de T1-220): `prepararDestino` sin carrera entre `lstat` y `mkdir` (`mkdir` del padre con `recursive` y del destino sin él) y la ruta resuelta en `lstat`, `readdir`, las aperturas y el `rm`, con tests.
- T1-247 (`plataforma/ui`, humana, depende de T1-215): el reloj compacto de T1-215 medido en Firefox y WebKit con Playwright (375 y 1280 px, texto y zoom al 200 %, dos temas), sin tocar `apps/web/playwright.config.ts` (archivo de control).
- T1-248 (`plataforma/eventos`, humana, prioridad alta, `lista`, depende de T1-227 y T1-250): grants explícitos y mínimos **solo a `crm_worker`** (ADR 0018, B) para que el worker despache y entregue (SELECT y UPDATE por columna en `eventos.outbox` y `eventos.entregas`, INSERT en `recepciones`, solo SELECT en `suscripciones`), el esquema de pg-boss instalado por el migrador, un test de punta a punta (publicar, despachar y entregar) como `crm_worker` y un test de catálogo de que `crm_worker` tiene solo la lista cerrada y `crm_app` no recibió nada de eso.
- T1-249 (`apps/worker`, humana, `lista`, depende de T1-248 y T1-250): pg-boss con `migrate: false` en producción, `DATABASE_URL_WORKER` (credencial de `crm_worker`) obligatoria en producción en lugar de la `DATABASE_URL` de `crm_app`, y el arranque de punta a punta con esa credencial.
- T1-250 (`plataforma/db`, humana: toca roles, ADR 0011): `crm_worker` en las bases de prueba (`rolesDePrueba.ts`, como `crm_exportacion` de T1-124), `LOGIN`, miembro de `crm_app` con `inherit true, set false`, sin CREATE en la base, y `base.urlWorker`, con tests de que existe, hereda de `crm_app`, no puede asumirlo y no tiene CREATE.
- `docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md`: rol propio del worker (`crm_worker`) o ampliar `crm_app`, y quién instala el esquema de pg-boss. Escrito en `Propuesta`; `Aceptada` el 2026-12-09 por la sesión de revisión, por delegación de Lorenzo, revisar al cierre: **B + ii**, con la credencial en `DATABASE_URL_WORKER`.
- `plan/decisiones.md`: cinco filas del 2026-12-09 en «Aceptadas por delegación»: el corte de la cifra con un span vacío (T1-215), el `estadoConstatado` sin acta (T1-175), el paso 6 con la `key` (T1-214), los permisos del despachador y de pg-boss para el worker (T1-227; marcada como superada en lo que dejaba abierto) y la aceptación del ADR 0018 (B + ii).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-09 de las PR #243, #244, #245, #248 y #249; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`a43ebf2`), `origin/tarea/T1-214` (`1bed233`), `origin/tarea/T1-220` (`b1194d4`), `origin/tarea/T1-215` (`e5c7cfe`) y `origin/tarea/T1-175` (`9ec81b5`); T1-248, T1-249 y el ADR 0018 contra `origin/tarea/T1-243` (`49cd8ce`), `origin/tarea/T1-227` (`3a4055a`) y pg-boss 12.38.1 instalado; las líneas citadas están en cada tarea.
- ADR 0012, «Contexto», punto 1, y T0-30, criterio 9: una automática no depende de una humana.

## Notas

- Creada el 2026-12-09; `hecha` al integrarse. Ids desde T1-244: la PR #251 (T1-229, sin integrar) usa T1-229 a T1-242. T1-248 y T1-249 se sumaron el mismo día, con el pedido sobre la PR #249.
- Ya cubierto, sin duplicar:
  - **La `key` del detalle:** T1-87 (hecha) ya tiene dos tests en `DetalleDelSuceso.test.tsx` (líneas 630 y 648) que cambian de suceso sin volver a montar la página y cubren lo leído y la lectura tardía. T1-244 suma lo que falta del estado (motivo escrito, `faltaMotivo`, error) y la prueba de que todos fallan sin la `key`.
  - **axe del paso 6 y 400 de la lectura:** ninguna tarea los cubría; T1-185 y T1-132 dejaron el alta con el esquema de la real, no la lectura de T1-87, que la agrega T1-214. De ahí T1-245.
  - **Carrera y ruta resuelta de la exportación:** ninguna tarea ni fila; la fila del 2026-12-02 «Archivos de la exportación sin seguir enlaces ni pisar lo que existe» es la de T1-220. De ahí T1-246.
  - **Firefox y WebKit:** ninguna tarea; T1-191 (hecha) mide el reloj compacto en `/sistema-de-diseno` solo en Chromium. De ahí T1-247.
  - **Permisos del despachador y pg-boss:** T0-41 y T1-227 los dejaron anotados «sin tarea abierta»; T2-86 (`plataforma/eventos`) no los cubre, aunque sí toca permisos de base: sus columnas nuevas de `eventos.outbox` y `eventos.suscripciones` suman grants por columna a `crm_app` y `crm_worker`, así que en la revisión de la PR #252 pasó a humana y a depender de T1-248 (y con ella T2-26). De ahí T1-248 y, por un módulo por tarea, T1-249.
  - **T1-175:** la interpretación ya estaba en las Notas de T1-175 (`origin/tarea/T1-175`, «Interpretación (a validar…)»); se anota la fila de decisión, sin tarea nueva.
- ADR 0018: se escribió porque ampliar `crm_app` le daría a la API (que usa la misma credencial) los secretos HMAC de `eventos.suscripciones`, marcar el outbox como despachado y encolar o borrar trabajos de pg-boss, contra el mínimo privilegio del ADR 0011; el ADR 0015 resolvió un caso igual con un rol propio. Es una decisión de arquitectura (`CLAUDE.md`): T1-248 y T1-249 quedaron `bloqueada` hasta que se decidiera. La sesión de revisión lo aceptó el 2026-12-09 por delegación de Lorenzo (B + ii): T1-248 y T1-249 pasaron a `lista` con los criterios ajustados a `crm_worker` y dependen además de T1-250.
- Credencial del worker: `DATABASE_URL_WORKER`, no `DATABASE_URL`. `apps/worker/src/configuracion.ts` lee hoy `DATABASE_URL` (obligatoria en producción) y `.env.example`, `docker-compose.yml` y CI la comparten con la API; con una variable propia, como `DATABASE_URL_EXPORTACION` (ADR 0015, `configuracionDeExportacion.ts`), el worker de producción no arranca sin ella en lugar de seguir en silencio con la de `crm_app`. Va en `configuracion.ts` (T1-249), no en `configuracionDeLosModulos.ts`, que lee las variables `CONCESION_*`.
- Todas las tareas nuevas son humanas por su dependencia (ADR 0012, «Contexto», punto 1; T0-30, criterio 9): T1-214, T1-220, T1-215 y T1-227 son humanas y no están integradas. T1-246 lo sería igual, como T1-220 (exportación con datos reservados, técnico 9.2.6). Ninguna cambia asserts existentes.
- No toca código, archivos de control ni `docs/fuentes/`.
- **Para Lorenzo (archivos de control, ADR 0018; no los hace ninguna tarea):**
  1. `infra/postgres/01-roles.sh`: crear `crm_worker` (`LOGIN`, `nosuperuser nocreatedb nocreaterole noreplication nobypassrls`, clave de `CRM_CLAVE_WORKER`), `grant connect` en la base (sin CREATE ni TEMPORARY) y `grant crm_app to crm_worker with inherit true, set false`.
  2. `docker-compose.yml`: lo mismo para la base de `pnpm infra` (pasar `CRM_CLAVE_WORKER` al servicio de PostgreSQL si hace falta) y `DATABASE_URL_WORKER` con la credencial de `crm_worker` para el worker.
  3. CI (`.github/workflows/ci.yml`): `CRM_CLAVE_WORKER` si los jobs fijan las otras claves, y `DATABASE_URL_WORKER` en todo job que arranque el worker. Los tests de integración no lo necesitan: las bases de prueba crean `crm_worker` con `rolesDePrueba.ts` (T1-250).
  4. `.env.example`: `DATABASE_URL_WORKER` (credencial de `crm_worker`, obligatoria en producción para el worker).
  5. Despliegue y base gestionada: crear el rol con la membresía `set false` (si la base gestionada no lo permite, es motivo para revisar el ADR 0018), pasarle al worker `DATABASE_URL_WORKER` y sacarle la `DATABASE_URL` de `crm_app`: en producción el worker deja de usarla (T1-249).
