---
id: T2-23
titulo: Tráfico: mensajería y reportes con los trenes, registro de trenes por estación y entrega de turno
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-05, T2-13]
requisitos: [REQ-TRA-021, REQ-TRA-022, REQ-TRA-023]
requiere_humano: false
---

## Objetivo

Registrar los mensajes con los trenes y sus reportes tipados, el registro de trenes de cada estación con personal y el parte de entrega de turno del centro de control.

## Criterio de aceptación

- Cada mensaje queda con número, tipo (macro o texto libre), emisor, destinatario, hora y circulación, y no se puede alterar (la base lo rechaza); los reportes codificados se convierten en registros tipados. Consume por nombre con esquema propio (lector tolerante, ADR 0009 §3) `stc.mensaje.recibido` (número, macro, campos, texto, emisor, destinatario, horas), documentado en `SPEC.md`; STC (T2-65) lo publica con al menos esos campos (test REQ-TRA-021).
- Un reporte de anomalía de vía con ramal y km publica `trafico.anomalia-de-via.reportada` para boletines y mantenimiento; un problema de locomotora o un tren detenido cambia el estado de la circulación y queda a la vista del CT; los pedidos de explicación por infracciones quedan ligados a la circulación y a la persona (test REQ-TRA-021).
- Cada estación con personal tiene su registro con todas las columnas del art. 074, alimentado desde las circulaciones y los mensajes; una corrección no borra el asiento original, que sigue visible con quién y cuándo; la toma y la dejada de servicio quedan con hora; el registro de un día se cierra y se emite con huella (test REQ-TRA-022).
- El parte de entrega de turno se genera solo con cada rubro del art. 066 a la hora de corte; el saliente agrega novedades y el entrante lo recibe con su firma y hora; un turno sin parte recibido queda marcado; las discrepancias entre órdenes del CCT y confirmaciones de estaciones salen calculadas (test REQ-TRA-023).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-022 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- RO de Belgrano arts. 066 y 074; técnico 9.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda el contrato de eventos fijado por el consumidor.
