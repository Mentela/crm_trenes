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
- El historial pasa por el recorte de lo reservado del dominio (personas, pedidos de informe, descargos: Ley 25.326, art. 4) igual que en la rama de T1-75, salvo lo que la revisión de la #199 dejó completo para la autoridad (los textos libres, que ya exigen autoridad y motivo y quedan auditados).
- Si la exportación general del módulo (`GET /sucesos/exportacion`) lleva historial, sigue la regla de los textos libres: sin el rol `datos_reservados`, «[reservado]».
- `manifiesto.json` lista `historial_de_auditoria.json` con su huella, como los demás archivos del paquete (revisión de la #199, punto 3), y la auditoría de la exportación guarda esa huella.
- Tests con REQ-SUC-017 (y REQ-SUC-016 si cambia la general) en el título: el historial está, recortado, con su huella en el manifiesto; dos empresas y dos ramales, cada una ve solo lo suyo; una exportación previa para otra autoridad aparece sin su motivo. Con este test, REQ-SUC-017 puede pasar a `Estado: hecho`.

## Fuentes

- Revisión de la PR #199 (T1-75), puntos 1 a 4, 2026-12-01, aplicada por delegación de Lorenzo (`plan/decisiones.md`).
- REQ-SUC-016 y REQ-SUC-017; técnico 8.4.1.1, 8.4.2 y 8.3.3; contrato 7.2.10.2, 7.6.4.2 y 24.3.3; Ley 25.326, art. 4.
- Código de referencia en `origin/tarea/T1-75`: `modulos/sucesos/src/aplicacion/exportacion.ts` (`historialDelSuceso`, `exportarExpedienteParaAutoridad`) y `src/dominio/exportacion.ts`.

## Notas

- Creada por T1-186 (2026-12-01). Humana como T1-75 (datos reservados ante una autoridad) y porque depende de T1-75 y de T1-187, que son humanas.
- REQ-SUC-017 pasa a `hecho` solo con esta tarea: T1-75 lo deja `en-curso` (sale sin historial de auditoría).
- Si T1-187 pasa a `bloqueada` (ADR por cambio de esquema del registro), esta queda bloqueada con ella.
