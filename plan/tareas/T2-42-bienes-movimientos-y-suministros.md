---
id: T2-42
titulo: Bienes: movimientos del inventario vivo y titularidad de los servicios de los inmuebles
etapa: 2
modulo: modulos/bienes
estado: lista
depende: []
requisitos: [REQ-BIE-009, REQ-BIE-020]
requiere_humano: false
---

## Objetivo

Mantener vivo el inventario después de la TdP con movimientos fundados y registrar quién es titular de cada servicio de los inmuebles.

## Criterio de aceptación

- Cada alta, baja, reemplazo, cambio de estado, de ubicación o de afectación queda como movimiento con fecha, motivo, documento de respaldo y autor (test REQ-BIE-009).
- Una baja exige motivo (desafectación aprobada, reemplazo, destrucción o restitución) y nunca borra el bien; un bien de reemplazo queda vinculado al reemplazado (test REQ-BIE-009).
- Cada suministro se registra por inmueble con prestador, número de suministro, titular del servicio, titular dominial y parte que lo usa, guardados por separado; el listado de suministros que siguen a nombre de BCyL después de la TdP sale por línea (test REQ-BIE-020).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BIE-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 6, 9.5 y 10

## Notas

- Creada por T0-31 (planificación de la etapa 2).
