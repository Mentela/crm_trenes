---
id: T2-75
titulo: Boletines: boletines de servicio con 24 horas, itinerario anunciado y reglamento operativo vigente
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-11, T2-72, T2-73]
requisitos: [REQ-BOL-013, REQ-BOL-014, REQ-BOL-026, REQ-BOL-010, REQ-BOL-027]
requiere_humano: true
---

## Objetivo

Emitir los boletines de servicio con su anticipación de 24 horas, anunciar cada itinerario nuevo y tener a disposición de los operadores el reglamento operativo vigente.

## Criterio de aceptación

- El número de un BS sale de la serie consecutiva de la línea sin huecos ni repetidos; solo una persona de la lista de funcionarios facultados lo emite; se rechaza un BS cuya vigencia empiece antes de 24 h desde la hora de distribución registrada; uno que modifica un artículo del RO no se emite sin el número y la fecha de la resolución que lo aprueba; la distribución queda con destinatarios, hora y constancia (test REQ-BOL-013).
- Un itinerario nuevo (`trafico.itinerario.publicado`, T2-11, por nombre con esquema propio, lector tolerante, ADR 0009 §3) no entra en vigencia sin un BS asociado distribuido al menos 24 h antes; el BS del itinerario guarda la fecha de vigencia que usa el boletín de vías diario (T2-77) para reiterar el aviso (test REQ-BOL-014).
- Cada BS tiene línea y su sector (ramal y km, o SB); la consulta de vigentes de T2-73, dado un ramal, un tramo de km o una lista de SB y una hora, suma los últimos BS vigentes del sector a los BV y renglones, o «NIL» si no hay ninguno (test REQ-BOL-010).
- Las tablas de BS, su distribución con constancias y las versiones del RO con sus constancias rechazan el DELETE (trigger) (test REQ-BOL-027).
- Cada versión del RO tiene vigencia, resolución que la aprueba y documento con huella; dada una fecha devuelve la versión vigente; un cambio aprobado se difunde por BS a cada operador con constancia de recepción, y el listado de operadores sin constancia se emite por versión (test REQ-BOL-026).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-BOL-014 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-77.
- Pasa REQ-BOL-026 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-BOL-027 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- RO de San Martín y Urquiza arts. 2, 14, 105 y 161; técnico 5.4.4.3; contrato 7.3
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): cierra REQ-BOL-010 con los últimos BS vigentes del sector (agrega T2-73 a depende), deja REQ-BOL-014 en curso porque el aviso en el boletín diario es de T2-77 y cubre el rechazo del DELETE de sus tablas (REQ-BOL-027, lo cierra T2-81).
