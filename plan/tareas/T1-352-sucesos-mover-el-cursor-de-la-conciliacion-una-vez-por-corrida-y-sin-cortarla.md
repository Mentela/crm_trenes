---
id: T1-352
titulo: Sucesos: la conciliación de cargas mueve el cursor una vez por corrida, y una falla al moverlo no corta la corrida
etapa: 1
modulo: modulos/sucesos
estado: hecha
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
- **Plan (2026-12-18, agente):** (1) tests `REQ-SUC-010` nuevos de los cuatro criterios, en un `describe` aparte al final de `src/aplicacion/conciliacionDeCargasDeEvidencia.test.ts`; (2) el cursor se mueve una vez, en un `finally` alrededor del recorrido, y una falla al moverlo va al `warn` sin lanzar; (3) verificar, revisión y PR.
- **Hecho (2026-12-18):**
  - `conciliarCargasDeEvidencia` guarda la última carga mirada (`ultima`, con cualquier desenlace: marcada, pendiente, con error o ya resuelta) y mueve el cursor una sola vez por corrida, en el `finally` del recorrido: a `null` si la corrida llegó al final sin llenar el lote y no la cortó la señal; si no, a la última carga mirada. Si la señal la corta antes de mirar ninguna, el cursor no se toca (como antes). Se quita el upsert por carga (N+1: 500 escrituras sobre la misma fila por corrida con el lote por omisión).
  - `moverElCursorSinCortar` envuelve el upsert: si falla, `warn` en el log del worker con el nombre, el mensaje y el SQLSTATE del error (sin `detail`, sin el id ni la clave de la carga) y la corrida devuelve su resultado. El cursor queda donde estaba: la próxima corrida sigue desde ahí, y las cargas que esta marcó ya quedan fuera de la lista. El armado del error para el log se comparte con el `catch` por carga (`errorParaElLog`, mismo contenido que antes).
  - Tests nuevos (`describe` «el cursor de la conciliación se mueve una vez por corrida y sin cortarla (T1-352)»), contra PostgreSQL y MinIO reales, con un helper `cursor()` que lee la fila y otro `conFalla()` que crea y borra un trigger de prueba:
    - el cursor avanza después de una carga que va a `conError` (trigger sobre la marca de esa carga, `lote: 1`) y la corrida siguiente sigue con la de atrás;
    - el corte por `senal` (abortada mientras se consulta la primera de tres) deja el cursor en la primera y la corrida siguiente consulta solo la segunda;
    - lote mayor que las candidatas vuelve el cursor a `null`, y una corrida vacía con el cursor en la última carga también;
    - una falla al mover el cursor (trigger sobre `cursor_de_la_conciliacion_de_cargas`) no corta la corrida: devuelve la carga fallida marcada, deja un solo aviso sin la clave ni el usuario, y el cursor queda donde estaba. Este fallaba antes del cambio (la excepción salía de la corrida); los otros tres cubren las mutaciones del cursor que sobrevivían (corte por señal y vuelta al principio) y pasan antes y después.
  - Ningún assert existente cambió. Sin migraciones ni cambios en otros archivos del módulo. `docs/arquitectura.md` ya tiene el patrón (T1-346): no se agrega nada.
  - Revisión: la sesión no tiene herramienta de subagentes, así que la revisión con el rol de `revisor-codigo` la hizo el mismo agente sobre el diff (sin cambios de seguridad: no hay endpoints, permisos ni SQL nuevo). Sin problemas críticos ni altos.
- **Hallazgos de la revisión de la PR #379 (2026-12-18):** dos huecos de cobertura, sin cambios en el código de la aplicación. Dos tests `REQ-SUC-010` nuevos en el mismo `describe`, sin tocar los existentes:
  - el aviso de la falla al mover el cursor no lleva el id de la carga donde iba a quedar (el test de la falla al mover el cursor prometía «sin datos de la carga» pero no lo verificaba). Mata la mutación M9 (`cargaId: id` en el `warn` de `moverElCursorSinCortar`), que antes sobrevivía.
  - una señal ya abortada antes de mirar la primera carga, con el lote lleno de candidatas y el cursor en una carga, no consulta ninguna clave y deja el cursor donde estaba; la corrida siguiente sigue desde ahí. Mata la mutación M2 (`if (true)` en la guarda `ultima !== null` del `finally`), que antes sobrevivía.
  - Ambos pasan con el código actual y fallan con su mutación aplicada (probado a mano).
