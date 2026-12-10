---
id: T1-257
titulo: API: montar la ruta de verificarParaTerceros con statement_timeout en los recorridos de la cadena
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-212]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

T1-212 (PR #253, `origin/tarea/T1-212`, `a6277eb`) deja `verificarParaTerceros` en `@crm/auditoria` sin ruta: sus Notas dicen que montarla en la API es otra tarea, que quien la monte pasa `request.usuario` y nunca el cuerpo, y que «con varios procesos de la API, cada uno suma sus 2 turnos, y un recorrido sigue sin `statement_timeout`». Ninguna tarea de `plan/tareas/` la montaba. La revisión de la PR #253 (sesión del 2026-12-09, por delegación de Lorenzo) pidió que la ruta acote los recorridos con `statement_timeout`.

## Criterio de aceptación

- Ruta en `apps/api` (junto a `src/salud.ts` y `src/auditoria.ts`; el método y el camino los fija la tarea, por ejemplo `POST /auditoria/verificacion-para-terceros` con el cuerpo `{ hasta? }`) que llama `verificarParaTerceros(db, request.usuario, cuerpo, { anclajes })` con la conexión raíz (`Kysely`, nunca una transacción) y responde el `ResultadoParaTerceros` tal cual, con su esquema en el OpenAPI (`src/openapi.ts`). La autoridad sale de `request.usuario` (`plataforma/identidad`), nunca del cuerpo ni de la consulta.
- **El 403 lo decide `verificarParaTerceros`.** La ruta no exige el rol `cnrt` en `config.permiso` antes de llamar (si no, el rechazo no quedaría auditado ni contaría para el tope de T1-212), y no deja un segundo registro de consulta en la cadena por el mismo pedido (`auditarConsultasEn`, `src/auditoria.ts`): la tarea elige cómo y lo deja en `docs/arquitectura.md`. Los 403, 422 y 429 salen como `application/problem+json` (`src/problema.ts`).
- **Anclajes publicados.** Los anclajes vienen de la composición (los publicados con `anclarCabeza()`), nunca del pedido. Si hoy no hay dónde leer los anclajes publicados desde `apps/api`, es una decisión de arquitectura: ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`.
- **`statement_timeout` en los recorridos de la cadena.** Cada sentencia del recorrido (los lotes de `leerLote` y la cuenta del tope) corre con un `statement_timeout` explícito, constante con un comentario que cite el motivo (un recorrido de toda la cadena no puede tomar una conexión sin límite; T1-212, Notas). Si hace falta, con un pool propio de la ruta armado con `crearPool` (`plataforma/db/src/pool.ts`: `OpcionesDePool` pasa `statement_timeout` de `pg.PoolConfig`) y `max` mayor que `VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS`; si exige cambiar `verificarParaTerceros`, es otra tarea de `plataforma/auditoria`, no esta. Tests en `apps/api`, con REQ-PLA-003 en el título: la conexión que usa la ruta tiene el `statement_timeout` configurado (`show statement_timeout`); con un valor bajo y un recorrido largo (`{ lote: 1 }` sobre una cadena larga, o `pg_sleep` en un doble), la ruta responde un error 5xx `application/problem+json` sin detalle de la base, no queda registro `verificar-cadena` de ese pedido, la conexión vuelve al pool y otra consulta la consigue.
- Tests de la ruta con REQ-PLA-003 en el título, con usuarios de prueba del verificador: `cnrt` recibe 200 con solo el estado; sin el rol, 403 auditado; el cuerpo con `autoridad` o `huella` no cambia la autoridad auditada; pasado el tope, 429.
- `pnpm verificar` pasa.

## Fuentes

- Notas de T1-212 (`origin/tarea/T1-212`, `a6277eb`, líneas 44 y 55) y revisión de la PR #253, sesión del 2026-12-09.
- REQ-PLA-003; técnico 9.1.4, 9.2.5 y 10.2; ADR 0008 (pool por proceso).
- Verificado contra `origin/tarea/T1-212`: `plataforma/auditoria/src/terceros.ts` (`verificarParaTerceros`, líneas 132 a 193; `VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS`, línea 48); contra `origin/desarrollo` (`0348382`): `plataforma/db/src/pool.ts` (`crearPool`, `OpcionesDePool`), `apps/api/src/auditoria.ts`, `src/app.ts` y `src/salud.ts`.

## Notas

- Creada por T1-255 (2026-12-09). Humana: depende de T1-212 (humana; ninguna automática depende de una humana, ADR 0012 §1) y expone a la CNRT la verificación de la cadena (técnico 10.2).
- El límite global de turnos con varias réplicas queda por proceso (`plan/decisiones.md`, «Pendientes de revisar», fila «Límite global de turnos de verificarParaTerceros»); esta tarea no lo resuelve.
- Si T1-256 se toma antes, la ruta hereda el 403 antes que la validación del cuerpo; si no, el test del 403 con cuerpo inválido queda para T1-256.
