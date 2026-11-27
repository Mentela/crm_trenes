---
id: T2-06
titulo: Acceso: contenido mínimo de la solicitud desde el procedimiento vigente y procedimiento propio de los subcontratistas
etapa: 2
modulo: modulos/acceso
estado: lista
depende: []
requisitos: [REQ-ACC-004, REQ-ACC-030]
requiere_humano: false
---

## Objetivo

Que la solicitud de acceso tome sus campos obligatorios de la versión aprobada del procedimiento (T1-80), se pueda comparar con otras y que un subcontratista de ramal tramite con su propio procedimiento. El informe mensual del subcontratista es T2-57.

## Criterio de aceptación

- Los campos obligatorios salen de la versión aprobada del procedimiento y cambian con ella sin tocar código; mientras no haya texto de la Res. MEC 1984/2026, el contenido mínimo es el del requisito, con la nota «Interpretación: validar con el asesor» (test REQ-ACC-004).
- Una solicitud incompleta no se admite y el operador recibe la lista de faltantes; la admisión registra fecha y hora de recepción, que no se pueden modificar (la base lo rechaza) (test REQ-ACC-004).
- Dos solicitudes se comparan campo por campo con la regla de similitud vigente, versionada (test REQ-ACC-004).
- Un subcontratista opera como empresa propia sobre sus ramales: tramita solicitudes con la versión aprobada del procedimiento o con una modificación aprobada para su ramal, y sus datos no los ve otro subcontratista (test de integración con dos subcontratistas, REQ-ACC-030).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-030 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-57.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.1 y 7.2.5; técnico 5.4; circular 5, consulta 83

## Notas

- Creada por T0-31 (planificación de la etapa 2).
