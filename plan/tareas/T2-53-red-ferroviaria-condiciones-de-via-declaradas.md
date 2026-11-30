---
id: T2-53
titulo: Red ferroviaria: declaración de las condiciones de vía con versión, huella y diferencias con la red vigente
etapa: 2
modulo: modulos/red-ferroviaria
estado: lista
depende: [T2-01, T2-02, T2-03, T2-04, T1-120]
requisitos: [REQ-RED-029]
requiere_humano: true
---

## Objetivo

Generar la declaración de las condiciones de vía desde la red vigente y controlar las diferencias posteriores. Es un documento con efecto ante la autoridad (500 UP por día): lo aprueba una persona.

## Criterio de aceptación

- La declaración se genera con `@crm/informes` desde la red vigente a una fecha de corte, con versión y huella, y regenerarla con el mismo corte da el mismo documento (test REQ-RED-029).
- Si después cambia la velocidad, la carga o la situación de un tramo sin una declaración nueva, el tramo sale en el listado de diferencias con los días transcurridos y la exposición de 500 UP por día, por tramo (nota «Interpretación: validar con el asesor») (test REQ-RED-029). La publicación en la web es de WEB.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-RED-029 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico 5.5.1; anexo IV 5.2

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
