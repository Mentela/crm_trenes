---
id: T1-345
titulo: Plan: seguimientos de las PR #356 a #361 (errores de la conciliación de cargas, daños que bloquean antes de autorizar y deuda técnica)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones profundas de las PR #356 (T1-337), #357 (T1-328), #358 (T1-334) y #361 (T1-330) del 2026-12-16. Todas están integradas en `desarrollo` (`b7194b5`): las citas van al código integrado. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, una por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-346](T1-346-sucesos-la-conciliacion-de-cargas-aisla-el-error-de-cada-carga-y-no-repite-siempre-la-misma.md) (`modulos/sucesos`, automática): la conciliación de cargas de evidencia aísla la excepción de cada carga (hoy, si lanza fuera de la consulta al almacén, corta la corrida) y avanza con un cursor `(iniciada_en, id)` entre corridas, así las cargas que quedan pendientes o con error no ocupan siempre el lote. De la #358, ajustada por la sesión de revisión sobre esta PR.
  - [T1-347](T1-347-sucesos-los-danos-de-terceros-autorizan-antes-de-bloquear-la-fila.md) (`modulos/sucesos`, automática): `danoParaEscribir` autoriza antes de tomar la fila del daño con `FOR UPDATE`, como T1-223 con el suceso. Preexistente, de la #357; va a tarea por ser de seguridad.
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección e: cuatro filas al final. De la #356, `realSinContrato` copia la configuración de `informesDe`; de la #357, el cambio de fecha civil sin bienes afectados sin test; de la #358, la cobertura de `otra-huella`, `archivo-sin-huella`, las capas de concurrencia y el corte por señal; de la #361, el comparador de `enOrdenDeLectura`, que no es transitivo.
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones profundas de las PR #356 (T1-337), #357 (T1-328), #358 (T1-334) y #361 (T1-330), 2026-12-16.
- Código leído en `origin/desarrollo` (`b7194b5`): `modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.ts` y su test, `danos.ts`, `delSuceso.ts`, `sucesos.ts`, `tablero.ts` y `emisionTransaccional.test.ts`; `modulos/sucesos/src/http/expedienteConcurrencia.test.ts`; `apps/web/e2e/sucesos.spec.ts`.

## Notas

- **Ids:** el siguiente libre era T1-345 (`plan/tareas` llegaba a T1-344).
- **Automáticas:** T1-346 y T1-347 son de `modulos/sucesos`, sin asserts existentes que cambien. Las dos tocan solo `src/aplicacion/` y tests nuevos; pueden ir en paralelo (archivos distintos).
- **T1-341** ya se puede tomar: la #347 (T1-131) está integrada.
