---
id: T1-121
titulo: STC: renovaciones al reconfigurar la línea, evento al corregir la línea y triggers del simulador sin carrera
etapa: 1
modulo: modulos/stc
estado: hecha
depende: [T1-93]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #137 (T1-93). Toca el STC, así que la integra una persona. Va antes que T1-84, que depende de ella.

## Criterio de aceptación

- Hay un comportamiento definido para las renovaciones de licencia cuando cambia la configuración de la línea: se heredan o se piden de nuevo. Lo decide el pliego si lo dice; si no, se elige la opción más conservadora y se anota en `plan/decisiones.md` como pendiente. El arranque no informa «instrumento vencido» si la renovación está cargada. Test REQ-STC-002.
- Al corregir la línea de un sistema, se publica `stc.renovacion-actualizada` por cada renovación que se mueve.
- Los triggers que impiden que el simulador tenga renovaciones (contrato 7.7.2) toman el bloqueo necesario para que dos transacciones concurrentes no los salteen. Test con dos transacciones a la vez.

## Fuentes

- Revisión de la PR #137 (sesión de revisión, 2026-11-30); contrato 7.7.2.

## Notas

- Creada por T1-119 (2026-11-30).
- Deja REQ-STC-002 en `en-curso`; lo pasa a `hecho` T1-85, que la tiene como ancestro por T1-84 (revisión de la #141).
- Implementada (agente autónomo, 2026-11-30). Plan seguido (TDD, cada test primero en rojo): (1) regla pura del arranque con una configuración nueva de la línea (`dominio/arranque.ts`); (2) evento y auditoría de las renovaciones al corregir la línea (`aplicacion/sistemas.ts`, `moverRenovaciones`); (3) migración `0004-simulador-sin-renovaciones-sin-carrera.sql` con el test de dos transacciones a la vez (`src/db/simuladorSinRenovaciones.test.ts`); (4) SPEC.md y la línea del patrón en `docs/arquitectura.md`.
- Renovaciones al cambiar la configuración: el pliego no lo dice (contrato 7.7.2 solo pide licencias vigentes del sistema que opera). Se eligió lo conservador: **no se heredan, se piden de nuevo** en la configuración nueva, porque una licencia cargada para una configuración puede no respaldar a otra (otro sistema u otro proveedor). Si la renovación vigente está cargada solo en otra configuración de la línea, el arranque falla con el motivo nuevo `renovacion-en-otra-configuracion` (dice la referencia y las dos fechas desde las que rigen), no con «instrumento vencido». Los avisos siguen la misma regla (avisan el instrumento de la configuración que rige). **Pendiente de anotar en `plan/decisiones.md`** como decisión a confirmar por una persona: el alcance de esta tarea (solo `modulos/stc`, la tarea, `docs/arquitectura.md` y ADR) no deja tocar ese archivo; queda escrito en `modulos/stc/SPEC.md` y en el comentario de `renovacionEnOtraConfiguracion`.
- `MotivoQueImpideArrancar` (en `contratos.ts`) suma `renovacion-en-otra-configuracion`: cambio aditivo; T1-84, que arma el mensaje del arranque, tiene que contemplarlo.
- Corregir la línea: la cascada de la clave foránea ya movía las renovaciones; ahora cada una sube de versión, queda auditada (antes y después) y publica `stc.renovacion-actualizada` v1 con `cambios: ["linea"]`. `publicada` pasó a `lecturaDeRenovaciones.ts` como `renovacionPublicada` para usarla desde los dos casos de uso.
- Carrera de los triggers (contrato 7.7.2): `stc.renovacion_de_sistema_real()` toma `FOR SHARE` sobre su sistema. La clave foránea solo toma `FOR KEY SHARE`, que no choca con el `UPDATE` del tipo; `FOR SHARE` sí: si el cambio a simulador va primero, la carga espera y relee la fila ya cambiada; si la carga va primero, el cambio espera y `stc.simulador_sin_renovaciones()` ya ve la renovación (READ COMMITTED, que es lo que usa `enTransaccion`). Los dos órdenes tienen test con dos conexiones de `crm_app`; sin la migración los dos fallaban (la renovación y el cambio a simulador se confirmaban).
- Sin pantallas: no hay e2e. La revisión de `delta4c-dev:revision` se hizo en la misma sesión (no había herramienta para lanzar subagentes).
- REQ-STC-002 queda en `en-curso` (lo pasa a `hecho` T1-85, como dice la nota de creación).
- Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad; 358 archivos y 3408 tests).
