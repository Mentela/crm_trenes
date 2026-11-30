---
id: T2-58
titulo: Acceso: acta conjunta mensual y certificación trimestral de los servicios a SOFSE
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-35, T2-57]
requisitos: [REQ-ACC-032]
requiere_humano: true
---

## Objetivo

Generar el acta conjunta mensual de los servicios al operador de pasajeros y su certificación trimestral. Es un acta firmada por las dos partes: la aprueba una persona.

## Criterio de aceptación

- El acta conjunta del mes se genera con `@crm/informes` desde el registro mensual de servicios (T2-34) y se firma por las dos partes; firmada, publica `acceso.acta-conjunta.firmada` con los campos que fija peaje (T2-35) (test REQ-ACC-032).
- Un trimestre no se certifica si falta el acta de alguno de sus meses; la certificación queda con las dos firmas y su huella (test REQ-ACC-032).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-032 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-34), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Convenios de pasajeros del anexo 4 de los PBCP

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
