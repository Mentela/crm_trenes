---
id: T2-62
titulo: STC: recepción autenticada e idempotente, estado del enlace y recuperación tras una caída
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-24, T2-28, T2-61]
requisitos: [REQ-STC-005, REQ-STC-006]
requiere_humano: true
---

## Objetivo

Aceptar solo mensajes auténticos y sin duplicados, y llevar el estado del enlace con la recuperación ordenada de lo perdido.

## Criterio de aceptación

- La recepción verifica el origen con una interfaz `VerificadorDeOrigen` (el mecanismo del STC real, firma o certificado, se define con el manual; el simulador firma con una clave HMAC por variable de entorno); un mensaje sin autenticación válida se rechaza, no genera eventos y queda en el log de seguridad con su origen (test REQ-STC-005).
- Las credenciales del adaptador no están en el código ni en la base en claro; un mensaje repetido con el mismo identificador de origen no se procesa dos veces (test REQ-STC-005).
- Si el STC no responde ni envía latidos durante el tiempo configurado por línea, el enlace pasa a «caído» y publica `stc.enlace.caido` con la hora del último mensaje, con los campos que fija tráfico (T2-24) (test REQ-STC-006).
- Al reconectar se piden los mensajes pendientes, se procesan en el orden de origen sin duplicados, el enlace vuelve a «operativo» con `stc.enlace.operativo` y el hueco sin datos queda listado con inicio y fin; el historial de estados se consulta por línea y período (test REQ-STC-006).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Primera tarea del módulo que usa `ConsultasDeRed`: la fábrica del plugin (y la de `src/worker.ts` si un suscriptor lo usa) lo recibe como propiedad opcional de sus dependencias, así `apps/*` sigue compilando; un caso de uso que lo necesita y no lo recibió falla con un error claro (test). Lo inyecta T2-83 en `apps/api` y T2-84 en `apps/worker`. Los tests del módulo usan una implementación en memoria de la interfaz.
- Pasa REQ-STC-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Técnico 9.2.2 y 9.3.1 inc. 3

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
