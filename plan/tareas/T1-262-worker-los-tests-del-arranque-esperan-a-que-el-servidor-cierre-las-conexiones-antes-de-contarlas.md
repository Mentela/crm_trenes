---
id: T1-262
titulo: Worker: los tests de la señal en medio del arranque y de migraciones pendientes esperan el cierre de las conexiones
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-242]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento del hallazgo medio de la revisión de la PR #262 (T1-242), decidido por la sesión de revisión del 2026-12-10 por delegación de Lorenzo.

En `apps/worker/src/worker.test.ts` (`origin/desarrollo`, `fee385c`, ya con T1-242; las mismas líneas en `7c22fb7`), dos tests cuentan las conexiones apenas termina `detener()`, sin esperar:

- «una señal en medio del arranque espera a que termine y cierra todo lo que abrió» (línea 326): `const rows = [{ conexiones: await conexionesAbiertas(base) }]` y `expect(rows).toEqual([{ conexiones: 0 }])` (líneas 334 y 335);
- «REQ-PLA-003: con migraciones pendientes no arranca, lo dice y no migra ni deja nada abierto» (línea 346): `const conexiones = { rows: [{ n: await conexionesAbiertas(base) }] }` y `expect(conexiones.rows).toEqual([{ n: 0 }])` (líneas 357 y 358).

El servidor puede seguir listando en `pg_stat_activity` como `client backend` el proceso de un cliente que ya cerró y que el servidor todavía está terminando, así que el conteo puede dar 1 sin que haya fuga: el test es inestable con carga. El test de la línea 311 ya lo resuelve con `await expect.poll(() => conexionesAbiertas(base)).toBe(0)` (línea 323), con el comentario de la línea 322.

## Criterio de aceptación

- En los dos tests de arriba, el conteo pasa a `await expect.poll(() => conexionesAbiertas(base), { timeout: … }).toBe(0)` con un timeout acotado y explícito (unos pocos segundos, menor que el timeout del test), como la línea 323. Sigue exigiendo **0**: no se acepta 1 ni se filtra nada más en `conexionesAbiertas` (líneas 81 a 96).
- El resto de cada test no cambia: en el de la señal, `await expect(worker.iniciar()).rejects.toThrow(/deteniendo/)` (línea 336) y el comentario de la línea 333; en el de migraciones pendientes, `rejects.toBeInstanceOf(EsquemaDesactualizado)`, `detener()` que resuelve y la ausencia de los esquemas `plataforma`, `eventos` y `pgboss` (líneas 350 a 356).
- El test «REQ-PLA-003: el conteo de conexiones abiertas no esconde una conexión que abriría el worker» (líneas 311 a 324) queda igual, línea por línea.
- Estabilidad: 10 corridas seguidas de `pnpm vitest run apps/worker/src/worker.test.ts` mientras corre `pnpm test` en paralelo, sin ningún fallo; el comando y el resultado quedan en Notas.
- `pnpm verificar` pasa.

## Fuentes

- Revisión del 2026-12-10 de la PR #262 (T1-242), hallazgo medio; regla de delegación de Lorenzo (`plan/decisiones.md`).
- REQ-PLA-003; Notas de T1-242.
- Verificado contra `origin/desarrollo` (`fee385c`) y vuelto a verificar al reponerla (`7c22fb7`): `apps/worker/src/worker.test.ts`, líneas 73 a 96 (`conexionesAbiertas`, con la función en las líneas 81 a 96), 311 a 324, 326 a 337 y 346 a 359; las líneas citadas en el Objetivo y el criterio (322, 323, 333 a 336, 350 a 358) siguen con el mismo texto.

## Notas

- Creada por T1-264 (2026-12-10).
- **Humana:** cambia líneas de `expect` existentes. No se aflojan (siguen exigiendo 0 conexiones; solo esperan a que el servidor termine de cerrar, como ya hace la línea 323), pero el pre-commit y la regla de la casa piden que una persona lo vea.
- **Repuesta por T1-264 (2026-12-10):** pasó a deuda técnica por el corte de alcance (`plan/handoff-cierre.md`, sección e, en la PR #268) y volvió a la etapa el 2026-12-10 por la salvedad de costo operativo (el intermitente de `worker.test.ts` frena integraciones), aprobado por la sesión de revisión por delegación de Lorenzo. El contenido es el del archivo propuesto en `6378315`, con las líneas vueltas a verificar en `origin/desarrollo` (`7c22fb7`) y el título acortado a 120 caracteres como máximo (`RE_TITULO` de `.claude/workflows/construir-etapa.js`; el original tenía 152).
- **Qué se hizo (2026-12-28):** solo cambia `apps/worker/src/worker.test.ts`. El problema seguía en `desarrollo` (`0e08ca4`): los dos tests contaban una sola vez, sin esperar. Nadie lo había resuelto antes.
- **Asserts que cambiaron** (los dos pasan a `await expect.poll(() => conexionesAbiertas(base), { timeout: 5_000 }).toBe(0)`):
  - «una señal en medio del arranque espera a que termine y cierra todo lo que abrió»: exigía `expect(rows).toEqual([{ conexiones: 0 }])` en un solo conteo, apenas termina `detener()`. Ahora exige 0 en algún momento de los 5 segundos siguientes.
  - «REQ-PLA-003: con migraciones pendientes no arranca, lo dice y no migra ni deja nada abierto»: exigía `expect(conexiones.rows).toEqual([{ n: 0 }])` en un solo conteo. Ahora exige 0 en algún momento de los 5 segundos siguientes.
- El resto de los dos tests, `conexionesAbiertas` y el test «el conteo de conexiones abiertas no esconde una conexión que abriría el worker» no cambian.
- **Por qué 5 segundos:** el pool cierra solo una conexión ociosa a los 10 segundos (valor por omisión de `pg-pool`). Con un tope igual o mayor, una fuga se cerraría sola y el test quedaría en verde: no hay que subirlo hasta ahí. **Límite:** una conexión que quede abierta menos de 5 segundos ya no pone el test en rojo.
- **El control sirve** (cambios temporales, ya revertidos):
  - Con una conexión retenida a mano antes del conteo, los dos tests fallan (`expected 1 to be +0`).
  - Sin cerrar pg-boss en `detener()` (`close: false`), el de la señal falla con 4 conexiones; con el assert viejo también fallaba.
  - Sin `pool.end()` en `detener()`, el de migraciones pendientes falla. El de la señal queda en verde, y con el assert viejo también quedaba: en ese test el pool propio del worker no deja ninguna conexión abierta. No es algo que cambie esta tarea.
- **Estabilidad:** 10 corridas seguidas de `pnpm vitest run apps/worker/src/worker.test.ts --maxWorkers=2`, las 10 en verde (21 tests cada una), con carga de 8 a 38 en 4 núcleos. En paralelo corría, repetido, `pnpm test apps/worker plataforma/eventos plataforma/db --maxWorkers=2`: tres vueltas en verde (57 archivos y 824 tests cada una). No fue la suite completa porque la carga pasaba de 8 y la máquina la comparten otros trabajos.
- **Primer intento, con `pnpm test --maxWorkers=2` completo en paralelo:** 5 corridas en verde, con carga de 13 a 55, y se cortó por la carga. Esa suite paralela tenía en rojo los archivos que usan MinIO, porque se corrió sin las variables del MinIO local y la imagen de `cgr.dev` da 403 en esta red. No tiene que ver con este cambio.
- **El intermitente no se reprodujo acá:** el código anterior pasó 15 de 15 corridas de los dos tests, con carga de 14 a 22. El cambio se apoya en cómo cierra PostgreSQL las conexiones y en la revisión de la PR #262, no en una falla vista en esta tarea.
- **Verificación:** `pnpm lint`, tipos de `@crm/worker`, `pnpm limites` y `pnpm trazabilidad` en verde; `apps/worker`, `plataforma/eventos` y `plataforma/db` en verde; `apps/api`: 28 archivos y 353 tests en verde. La corrida completa con cobertura queda para el CI. Node 24.

## Para la revisión final

- **Tema:** 11. Asserts cambiados en tests existentes
- **Prioridad:** media
- **Qué cambió:** en `apps/worker/src/worker.test.ts`, dos tests que comprueban que el worker no deja conexiones abiertas a la base: el de la señal en medio del arranque y el de las migraciones pendientes (REQ-PLA-003). Antes exigían 0 conexiones apenas se apagaba; ahora exigen 0 dentro de los 5 segundos siguientes.
- **Por qué es sensible:** toca controles que ya existían. Si quedaran más débiles, el worker podría dejar conexiones abiertas al apagarse sin que ningún test lo note.
- **Qué mirar:** ¿está bien darle 5 segundos a la base para terminar de cerrar las conexiones, si una que queda abierta de verdad sigue poniendo el test en rojo?
- **Si está mal:** cada reinicio del worker podría dejar conexiones ocupadas en la base hasta agotarlas. Se corrige bajando el tiempo de espera en los dos tests; esta PR no cambia el worker.
