---
id: T1-127
titulo: DB: exportación completa dentro de una transacción dada y columnas de credenciales siempre excluidas
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: false
---

## Objetivo

Que `exportarEsquemaCompleto` sirva para la entrega del final de la concesión (T1-126): todos los esquemas y la verificación de la cadena sobre **una sola foto** de la base, y sin credenciales en el archivo aunque se pidan los datos reservados.

## Criterio de aceptación

- `exportarEsquemaCompleto` (y `exportarEsquema`) aceptan una transacción abierta por el llamador: si `db.isTransaction`, la usan en lugar de abrir otra (como `verificarCadena` de `@crm/auditoria`), y fallan con `ErrorDeExportacion` si esa transacción no es `REPEATABLE READ` (o `SERIALIZABLE`) de solo lectura (`current_setting('transaction_isolation')` y `transaction_read_only`). Los `set local` de formato siguen aplicándose y no cambian lo que ve el llamador fuera de la exportación más que lo que ya cambiaban.
- Credenciales: una opción nueva `credenciales` y la marca `credencial` en el comentario de una columna (como `reservado`) dejan la columna **siempre** fuera, también con `incluirReservados: true`. Formato de `credenciales`: lista de `tabla.columna` del esquema que se exporta, el mismo de `reservados.columnas` (tipo `` `${string}.${string}` ``; por ejemplo `["suscripciones.secreto"]` al exportar el esquema `eventos`); una columna que no existe en el esquema hace fallar la exportación con `ErrorDeExportacion`, como en `reservados`. El manifiesto del esquema las lista aparte (`excluidos.credenciales`) con el mismo formato `tabla.columna`, sin ningún valor ni huella del valor.
- Tests (base de prueba):
  - dos esquemas exportados dentro de una misma transacción del llamador, con una escritura de otra conexión entre los dos, no ven esa escritura (misma foto); una transacción `READ COMMITTED` o de escritura hace fallar la exportación;
  - una columna pasada en `credenciales` y otra marcada `credencial` no aparecen en el CSV ni en el JSON con `incluirReservados: true`, y figuran en `excluidos.credenciales`;
  - sin transacción del llamador el comportamiento de T1-56 no cambia (los tests de T1-56 siguen pasando sin tocarlos).

## Fuentes

- `plataforma/db/src/exportacion.ts` (T1-56); `plataforma/auditoria/src/verificar.ts`.
- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); revisión de la PR #143.

## Notas

- Creada por T1-123 (revisión de la PR #143, tercera vuelta). Resuelve dos pendientes que estaban en las Notas de T1-126: la cadena verificada tiene que ser la del archivo entregado, y `eventos.suscripciones.secreto` (secreto HMAC de los webhooks, ADR 0003) no puede salir en la exportación.
- Excluir y no enmascarar: un valor enmascarado no sirve a quien recibe y deja en el archivo un dato derivado del secreto. Quien continúe el sistema regenera los secretos de las suscripciones con cada suscriptor.
- Marcar `eventos.suscripciones.secreto` con el comentario `credencial` es una migración de `plataforma/eventos` (otra tarea, opcional: T1-126 pasa la columna por la opción).
- T1-146 (2026-11-30): se fijó el formato de `credenciales` (`tabla.columna` del esquema exportado, como `reservados.columnas`) para que coincida con lo que pasa T1-126.
