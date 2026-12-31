---
id: T2-64
titulo: STC: registro inviolable de cada AUV y AUV de contingencia en el mismo registro
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-13, T2-24, T2-62]
requisitos: [REQ-STC-008, REQ-STC-018]
requiere_humano: true
---

## Objetivo

Guardar cada AUV y su ciclo tal como llega del STC, y las AUV de contingencia en el mismo registro con numeración propia.

## Criterio de aceptación

- Cada AUV guarda número, tren, tren delante (permisiva), tipo, SB de inicio y de fin, secciones, boletín de servicio vigente, restricciones por renglón, velocidad máxima, último vagón y observaciones, tal como llegaron; cada cambio es un registro nuevo encadenado y la base rechaza modificar o borrar uno; publica `stc.auv.registrada` con los campos que fija tráfico (T2-13) (test REQ-STC-008).
- Una alteración que alarga el destino, una cancelación con el tren fuera de la SB de origen o una AUV que no se confirma se registran igual y publican una inconsistencia para tráfico; la AUV vigente de un tren a una fecha y hora pasada se reconstruye (test REQ-STC-008).
- Una AUV de contingencia se carga con todos los campos del formulario del art. 6, con numeración propia sin chocar con la del STC; no queda vigente sin hora de OK y controlador; no se edita: se corrige anulándola con otra; al volver el enlace, una de contingencia vigente que se superpone en SB con una del STC publica una inconsistencia; la consulta de AUV de un tren devuelve las dos fuentes en orden (test REQ-STC-018).
- **Se aplica el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).** Una AUV de contingencia registra la que ya otorgó una persona por radio o teléfono: el sistema no la propone, no la numera antes ni la da por válida. El número que dictó el controlador se guarda como lo dictó y, repetido, se acepta y se marca. El número propio se asigna al guardar (tests REQ-STC-018).
- Ninguna respuesta dice «vía libre» ni «puede circular». Lo que viene del STC sale con su hora y el estado del enlace; con el enlace caído o un dato viejo, «sin dato» (tests).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-STC-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Técnico 9.2.5; contrato 24.3.3; ARO (STC) art. 6

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma dos criterios del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).
