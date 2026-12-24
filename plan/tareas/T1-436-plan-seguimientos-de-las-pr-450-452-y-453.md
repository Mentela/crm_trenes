---
id: T1-436
titulo: Plan: seguimientos de las PR 450, 452 y 453
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en la PR #450 y las filas de la revisión final de las PR #450, #452 y #453.

## Criterio de aceptación

- Existe la tarea T1-437.
- Las Notas de T1-408 tienen el límite que aceptó la sesión de revisión.
- `plan/revision-final.md` tiene las filas de la #450, la #452 y la #453.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tarea nueva:** [T1-437](T1-437-eventos-con-la-suscripcion-pausada-no-sale-ningun-envio.md): Eventos: con la suscripción pausada no sale ningún envío.
- En T1-408 cambian solo las Notas.
- La #440 y la #441 llevan su fila cuando se integren.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** queda pedida la tarea para que, con una suscripción pausada, no salga ningún aviso, tampoco los reintentos ya encolados (T1-437). En T1-408 cambian solo las Notas: suman un límite aceptado, que en un corte muy puntual un receptor puede recibir dos veces el mismo aviso. No cambia código.
- **Por qué es sensible:** hasta que esté T1-437, a un receptor dado de baja le pueden seguir llegando datos de accidentes cerca de una hora (Ley 25.326, artículos 9 y 11).
- **Qué mirar:** ¿está bien que T1-437 vaya con prioridad media y no frene la salida a producción?
- **Si está mal:** se le sube la prioridad y se suma a las condiciones de la sección d del handoff.
