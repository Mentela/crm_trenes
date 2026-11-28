---
id: T2-65
titulo: STC: mensajes y macros, y tripulación en la terminal de a bordo
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-23, T2-62, T2-64]
requisitos: [REQ-STC-009, REQ-STC-017]
requiere_humano: true
---

## Objetivo

Validar y guardar los mensajes del STC con un catálogo versionado de macros, y registrar la tripulación de cada terminal de a bordo.

## Criterio de aceptación

- Hay un catálogo versionado de macros con sus campos por línea; un mensaje de una macro conocida se guarda con sus campos validados (por ejemplo el 08 con prefijo, cantidad y SB y el 42 además con «SB libre»); uno de una macro desconocida o con campos inválidos se guarda en crudo, se marca y avisa; el texto libre se guarda completo (test REQ-STC-009).
- Cada mensaje queda con emisor, destinatario, hora de origen y de recepción y su respuesta en el registro encadenado, la base rechaza modificarlo o borrarlo, y publica `stc.mensaje.recibido` con los campos que fija tráfico (T2-23) (test REQ-STC-009).
- Cada login, embarque, desembarque, cambio de conductor y relevo se guarda con persona, rol, tren y hora; el relevo guarda las AUV vigentes en ese momento (test REQ-STC-017).
- Un login de una persona desconocida o sin el curso del STC vigente publica un evento para tráfico y personal; el curso se toma por nombre con esquema propio (lector tolerante, ADR 0009 §3) del evento de habilitaciones de personal, documentado en `SPEC.md` para cuando exista ese módulo (etapa 3) (test REQ-STC-017).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-STC-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-017 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- ARO (STC) de los boletines de servicio 38, 137 y 230; técnico 9.3.1 inc. 3
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-64 a depende, porque el relevo guarda las AUV vigentes que registra T2-64.
