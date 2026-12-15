---
id: T1-262
titulo: Worker: los tests de la señal en medio del arranque y de migraciones pendientes esperan el cierre de las conexiones
etapa: 1
modulo: apps/worker
estado: lista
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
