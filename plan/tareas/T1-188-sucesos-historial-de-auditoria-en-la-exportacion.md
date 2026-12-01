---
id: T1-188
titulo: Sucesos: el historial de auditoría en la exportación del expediente y del módulo, leído con @crm/auditoria
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-75, T1-187]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

REQ-SUC-017 pide que la exportación del expediente de un suceso para una autoridad incluya «documentos, evidencias con huella, comunicaciones e historial de auditoría» (técnico 8.4.2 y 8.3.3; contrato 7.6.4.2). Por la revisión de la PR #199 (2026-12-01), T1-75 sale sin `historial_de_auditoria.json`, porque lo leía con SQL directo sobre `auditoria.registro` (CLAUDE.md: nunca tablas de otro esquema). Esta tarea lo agrega con la lectura pública de T1-187.

## Criterio de aceptación

- El expediente para una autoridad (`POST /sucesos/:id/exportacion`) lleva `historial_de_auditoria.json` con los registros del suceso y de cada fila suya, leídos con `historialDeRecursos` de `@crm/auditoria` (T1-187) en la misma transacción REPEATABLE READ de solo lectura que el resto de la exportación. Ningún SQL ni Kysely sobre el esquema `auditoria` en `modulos/sucesos` (`pnpm limites` lo controla).
- El recorte del historial se vuelve a escribir: la rama de T1-75 ya no tiene `historialDelSuceso` ni `historialExportable` (los quitó el commit `6d364e2`, con su test de dominio). La referencia es `modulos/sucesos/src/aplicacion/exportacion.ts` (`historialDelSuceso`), `src/dominio/exportacion.ts` (`historialExportable`) y `src/dominio/exportacion.test.ts` del commit `6d364e2~1` (`b971c92`, la rama de T1-75 antes de la revisión; se ve con `git show 6d364e2~1:<ruta>`): la rama de la PR #199 ya no los tiene. La lectura se reemplaza por `historialDeRecursos` de T1-187; el recorte vuelve a `src/dominio/exportacion.ts` con su test de dominio con REQ-SUC-017 en el título (como el de ese commit: de lo reservado no salen huellas ni valores, solo ids; lo demás sale igual).
- Ley 25.326 (art. 4 y 5): `historial_de_auditoria.json` aplica el mismo recorte de datos reservados que las tablas del mismo paquete, con la misma regla de rol y de `incluirReservados`, para que el historial no exponga por la puerta de atrás lo que las tablas ocultan (los `antes` y `despues` del registro copian las filas). En el expediente (`POST /sucesos/:id/exportacion`), sin `incluirReservados` los registros de personas, pedidos de informe, descargos y documentos reservados salen recortados a sus ids, como sus filas; con `incluirReservados` (que exige el rol `datos_reservados`) salen como las tablas. Los textos libres salen completos para la autoridad, como en las tablas (revisión de la #199, punto 4). Si la exportación general del módulo (`GET /sucesos/exportacion`) lleva historial, sigue la misma regla que sus tablas: sin el rol `datos_reservados`, los textos libres como «[reservado]» y lo reservado recortado. Tests con el rol y sin él, y con `incluirReservados` en `true` y en `false`, que comparan el historial con las tablas del mismo paquete: nada que las tablas ocultan aparece en el historial.
- `manifiesto.json` lista `historial_de_auditoria.json` con su huella, como los demás archivos del paquete (revisión de la #199, punto 3), y la auditoría de la exportación guarda esa huella.
- Tests con REQ-SUC-017 (y REQ-SUC-016 si cambia la general) en el título: el historial está, recortado según el rol y `incluirReservados`, con su huella en el manifiesto; dos empresas y dos ramales, cada una ve solo lo suyo; una exportación previa para otra autoridad aparece sin su motivo. Con este test, REQ-SUC-017 puede pasar a `Estado: hecho`.

## Fuentes

- Revisión de la PR #199 (T1-75), puntos 1 a 4, 2026-12-01, aplicada por delegación de Lorenzo (`plan/decisiones.md`).
- REQ-SUC-016 y REQ-SUC-017; técnico 8.4.1.1, 8.4.2 y 8.3.3; contrato 7.2.10.2, 7.6.4.2 y 24.3.3; Ley 25.326, art. 4.
- Código de referencia del commit `6d364e2~1` (`b971c92`, la rama de T1-75 antes de la revisión; se ve con `git show 6d364e2~1:<ruta>`): la rama de la PR #199 ya no los tiene: `modulos/sucesos/src/aplicacion/exportacion.ts` (`historialDelSuceso`), `src/dominio/exportacion.ts` (`historialExportable`) y `src/dominio/exportacion.test.ts`. En `origin/tarea/T1-75`: `exportarExpedienteParaAutoridad` y el recorte de las tablas (`TEXTOS_LIBRES`, `incluirReservados`).
- Revisión de la PR #205 (plan), 2026-12-01, puntos 3 y 4, aplicada por delegación de Lorenzo.

## Notas

- Creada por T1-186 (2026-12-01). Humana como T1-75 (datos reservados ante una autoridad) y porque depende de T1-75 y de T1-187, que son humanas.
- REQ-SUC-017 pasa a `hecho` solo con esta tarea: T1-75 lo deja `en-curso` (sale sin historial de auditoría).
- Si T1-187 pasa a `bloqueada` (ADR por cambio de esquema del registro), esta queda bloqueada con ella.
