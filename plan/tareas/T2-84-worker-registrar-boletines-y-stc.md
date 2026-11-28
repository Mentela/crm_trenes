---
id: T2-84
titulo: Worker: registrar los suscriptores y tareas de boletines y STC con sus puertos
etapa: 2
modulo: apps/worker
estado: lista
depende: [T2-49, T2-62, T2-68, T2-74, T2-83]
requisitos: []
requiere_humano: true
---

## Objetivo

Registrar en el worker los suscriptores y tareas programadas de boletines y STC (alertas, relojes, latidos del enlace, conciliación de restricciones) con sus puertos.

## Criterio de aceptación

- `registro.ts` suma las fábricas de boletines y STC desde `composicion.ts`, con `ConsultasDeRed` y el adaptador del STC de la línea.
- Test de integración con pg-boss real: un suceso dado de alta crea su boletín de incidente, un renglón emitido llega al simulador y vuelve su acuse, y sin latidos el enlace pasa a «caído».

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `plan/tareas/T1-85-worker-registrar-stc-y-trafico.md`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-62, T2-68 y T2-74 a depende, porque su test usa los latidos del enlace (T2-62), el envío de restricciones al STC (T2-68) y el acuse en boletines (T2-74).
