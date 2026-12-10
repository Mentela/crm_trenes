---
id: T1-276
titulo: "Plan: deuda técnica de las PR #274 a #277"
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en la sección e (Deuda técnica) de `plan/handoff-cierre.md` los hallazgos bajos de la revisión de las PR #274 (T1-213), #275 (T1-232), #276 (T1-236) y #277 (T1-233). Por el corte de alcance del 2026-12-10 (`plan/decisiones.md`) no abren tarea en la etapa: no son de seguridad, de datos personales ni de plazos o efectos legales. No toca código.

## Criterio de aceptación

- Sección e, filas nuevas con fecha 2026-12-10, PR de origen enlazada a su tarea, archivo y línea verificados en la rama de la PR y qué hacer:
  - #274: el test de usos del historial no detecta un especificador no literal ni `createRequire`.
  - #275 y #277 (también #276): los asserts de `42501` que pueden pasar por falta de privilegio y no por la guarda.
  - #274: `verificar.ts` deja ver metadatos de la cola de depurados por el ancla; va con el futuro ADR de sal o HMAC.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión de las PR #274 a #277 (bajos que van a deuda por el corte de alcance).
- Verificado contra `origin/desarrollo` (`60e196f`), `origin/tarea/T1-213` (`23a6f7c`, PR #274), `origin/tarea/T1-232` (`7c63cc7`, PR #275), `origin/tarea/T1-236` (`47e50a2`, PR #276) y `origin/tarea/T1-233` (`5aa56c1`, PR #277).

## Notas

- Creada el 2026-12-10; `hecha` al integrarse. El id T1-276 estaba libre en `origin/desarrollo` y en las ramas `origin/tarea/*`.
- `historial-usos.test.ts` (rama T1-213): `esImportDinamico` (líneas 66-73) solo reconoce `import(...)` o `require(...)` con el especificador literal `"@crm/auditoria"` y el identificador `require` escrito tal cual. `const p = "@crm/auditoria"; await import(p)` o `createRequire(import.meta.url)("@crm/auditoria")` entregan el espacio de nombres entero sin que `espaciosDeNombres` (83-99) lo anote.
- El `42501` está en dos ramas y dos módulos: `modulos/acceso/src/http/versiones.test.ts:216-219` en la rama T1-232 (PR #275; la revisión citaba la 218, que es el `where`) y `modulos/ambiente/src/http/comunicaciones.test.ts:395-399` en la rama T1-233 (PR #277). En la rama T1-236 (PR #276, peaje) no hay un assert así en el diff: `peajeMaximo.test.ts` no espera `42501` y los de `modulos/peaje/src/db/migraciones.test.ts` (79 a 96) no cambian en la PR y ya comparan el mensaje en uno de ellos. Con `entorno.db` pasado a la credencial de la aplicación, una actualización que el rol no tiene otorgada da `42501` (`insufficient_privilege`), el mismo código que levanta la guarda.
- `verificar.ts:75-76` (rama T1-213): `anclable` se queda en el último registro que no se depura para ninguna autoridad, así que la diferencia entre la secuencia del ancla y la cabeza revela cuántos registros depurados hay al final de la cadena. La sección a ya tiene la fila «El historial no devuelve ninguna huella», que deja el compromiso con clave (HMAC o sal) para un ADR: la fila de deuda remite a ella.
- No toca código, archivos de control ni `docs/fuentes/`.
