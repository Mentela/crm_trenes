---
id: T2-63
titulo: STC: posición de cada tren y eventos de tren sin contacto
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-12, T2-19, T2-62, T2-64]
requisitos: [REQ-STC-007, REQ-STC-010]
requiere_humano: true
---

## Objetivo

Registrar cada posición que informa el STC y publicar los eventos para la escalada del tren sin contacto.

## Criterio de aceptación

- Cada posición se guarda con tren, locomotora, SB, ramal y km, velocidad, sentido, hora de origen y de recepción, y publica `stc.posicion.recibida` con los campos que fija tráfico (T2-12) (test REQ-STC-007).
- Una posición más vieja que la última no la reemplaza como actual; una fuera de la concesión (puerto de red) o fuera de las SB de la AUV vigente se marca y publica un evento; una hora de origen que difiere de la de recepción en más del margen configurado se marca como reloj desfasado (test REQ-STC-007).
- Con reloj simulado, un tren con AUV vigente que deja de reportar no genera nada a los 20 min justos y publica «alerta» al pasar los 20 min con el último punto y hora; «emergencia» al vencer la llegada prevista y «alto riesgo» 30 min después; una alarma del mismo tipo que llega del STC se vincula sin duplicarla; un mensaje del tren corta la cuenta y publica «contacto recuperado» (test REQ-STC-010).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-STC-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Técnico 9.2.3 y 9.3.1 inc. 3; RO de San Martín y Urquiza art. 116
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-64 a depende, porque marca las posiciones fuera de las SB de la AUV vigente y cuenta el tren sin contacto sobre la AUV vigente que registra T2-64.
