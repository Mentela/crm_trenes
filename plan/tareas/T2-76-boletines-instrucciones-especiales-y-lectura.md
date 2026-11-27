---
id: T2-76
titulo: Boletines: instrucciones especiales vigentes y confirmación de lectura antes de cada jornada
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-73, T2-75]
requisitos: [REQ-BOL-015, REQ-BOL-016]
requiere_humano: true
---

## Objetivo

Llevar las instrucciones especiales con sus versiones y el documento que las publica, y la confirmación de lectura de los boletines al tomar servicio.

## Criterio de aceptación

- Cada instrucción especial tiene número, versión, vigencia y el documento que la publica (boletín de novedades, BS, BV o itinerario); una anticipada por BV queda vinculada al BS que después la incorpora; solo un funcionario facultado la modifica o cancela, y la versión cancelada sigue consultable con el documento que la canceló; dada una fecha se listan las vigentes (test REQ-BOL-015).
- Al tomar servicio, el agente confirma que leyó los BS y BV vigentes de su territorio que se le muestran, con la hora; un BS o BV emitido después queda pendiente de lectura para ese agente; el listado de confirmaciones por agente, operador y fecha se exporta (test REQ-BOL-016; propuesta propia con la nota «Interpretación: validar con el asesor»).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-016 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- RO de San Martín y Urquiza arts. 2, 14, 40 a 43 y 142

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
