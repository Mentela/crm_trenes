---
id: T1-367
titulo: Plan: seguimientos de la #402 (conciliación de fotos) y criterio del job fallido en T1-207
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejó la revisión de la #402 (T1-300) del 2026-12-21.

## Criterio de aceptación

- [T1-207](T1-207-worker-registrar-la-conciliacion-de-fotos-de-bienes.md) suma un criterio: al registrar `bienes.conciliar-fotos`, el `retryLimit` queda fijado (por ejemplo, 0) y un test cubre el job `failed`, porque desde la #402 la corrida termina con `ConciliacionConErrores` si alguna foto tuvo un error no transitorio.
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección e: los cuatro bajos de la #402 y la decisión de la sesión de revisión sobre los errores del almacén:
  - `esErrorTransitorio` incompleto;
  - `proximaPendiente` pierde los errores acumulados;
  - `docs/arquitectura.md:204` no dice que la corrida termina con error;
  - una foto con un error permanente hace fallar el trabajo cada hora;
  - los errores del almacén no hacen fallar la corrida (decidido: queda en la sección e).
- `node herramientas/tareas.mjs` sin errores.

## Fuentes

- Revisión de la #402 (0f45a26) por la sesión de revisión, 2026-12-21.

## Notas

- La fila de `conciliacionDeFotos.ts:286-305` de la sección e ya dice que la resuelve la #402 (lo cargó T1-364). Cuando la #402 se integre, la próxima PR de plan la cita en `desarrollo`.
