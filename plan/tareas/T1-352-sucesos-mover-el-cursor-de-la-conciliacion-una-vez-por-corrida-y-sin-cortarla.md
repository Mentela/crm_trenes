---
id: T1-352
titulo: Sucesos: la conciliación de cargas mueve el cursor una vez por corrida, y una falla al moverlo no corta la corrida
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: [REQ-SUC-010]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión profunda de la PR #370 (T1-346), 2026-12-17. `conciliarCargasDeEvidencia` llama a `moverElCursor` después de cada carga (`modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.ts:328`) y al final de la corrida (`:331`), fuera del `try` que aísla el error de cada carga. Hay dos problemas:

- **Corta la corrida.** Si `moverElCursor` lanza, la excepción sale de la corrida y las cargas que seguían no se miran: justo lo que T1-346 quería evitar.
- **N+1.** Hace un upsert por carga mirada: con el lote por omisión (500), 500 escrituras sobre la misma fila por corrida.

## Criterio de aceptación

- El cursor se mueve una sola vez por corrida, en un `finally`, a la última carga mirada (o a `null` si la corrida llegó al final sin llenar el lote y no la cortó la señal). Si la señal corta la corrida, el cursor queda en la última carga mirada, como hoy.
- Una falla al moverlo se registra con `warn` en el log del worker, sin datos personales, y no lanza: la corrida devuelve su resultado.
- Tests `REQ-SUC-010` nuevos en `src/aplicacion/conciliacionDeCargasDeEvidencia.test.ts`, contra PostgreSQL real:
  - el cursor avanza después de una carga que va a `conError`;
  - el corte por `senal` entre cargas deja el cursor en la última carga mirada y la corrida siguiente sigue desde ahí;
  - una corrida con lote mayor que las candidatas vuelve el cursor al principio, y una corrida vacía también;
  - una falla al mover el cursor (por ejemplo, un trigger del test sobre la tabla del cursor) no corta la corrida ni pierde su resultado.
- Sin cambiar asserts de tests existentes. `pnpm verificar` en verde.

## Fuentes

- Revisión profunda de la PR #370 (T1-346), 2026-12-17 (mutaciones que sobreviven sobre el cursor: corte por `senal` y vuelta al principio).
- Código leído en `origin/desarrollo` (`ad341d3`): `modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.ts` y su test.

## Notas

- Creada el 2026-12-17 por [T1-348](T1-348-plan-seguimientos-de-las-pr-363-a-371.md).
- **Automática:** la aplicación del módulo y tests nuevos.
