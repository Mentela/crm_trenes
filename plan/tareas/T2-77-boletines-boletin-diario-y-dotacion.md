---
id: T2-77
titulo: Boletines: boletín de vías diario por tren y boletines vigentes de la dotación antes de partir
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-20, T2-21, T2-73, T2-75]
requisitos: [REQ-BOL-005, REQ-BOL-006, REQ-BOL-014, REQ-BOL-027]
requiere_humano: true
---

## Objetivo

Armar cada día el boletín de vías de cada tren programado y exigir que la dotación tenga los boletines vigentes antes de partir o en un relevo.

## Criterio de aceptación

- Para cada tren programado del día (`trafico.programa.emitido`, T2-20, por nombre con esquema propio, lector tolerante, ADR 0009 §3) arma su boletín de vías con todos los BV y renglones vigentes que se superponen con su recorrido en su horario, o «ninguno»; la entrega al conductor de cada operador queda con hora y constancia de recepción; un tren que parte (`trafico.circulacion.transicion`) sin constancia de entrega genera una alerta; un BV emitido después de la entrega genera un boletín complementario para los trenes afectados (test REQ-BOL-005; nota «Interpretación: validar con el asesor»).
- Desde la vigencia de un itinerario nuevo con su BS (T2-75), el aviso de su vigencia aparece en el boletín de vías diario de cada tren de la línea de los seis días siguientes y no en el séptimo (test REQ-BOL-014).
- Las tablas de boletines diarios, entregas con constancia, boletines complementarios y confirmaciones de la dotación rechazan el DELETE (trigger) (test REQ-BOL-027).
- Dado un tren, una hora y un recorrido, lista los BV y BS vigentes que la dotación debe tener; registrar la partida o el relevo exige la confirmación de que la dotación los recibió (copia entregada o descarga a bordo); una partida sin esa confirmación queda marcada y genera una alerta (test REQ-BOL-006).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-014 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-BOL-027 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- Técnico 5.4.4.3; RO de San Martín y Urquiza arts. 120 a 134 y 142
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): suma el aviso del itinerario en el boletín diario por seis días, que T2-75 le delegaba sin que estuviera, y cierra REQ-BOL-014; cubre el rechazo del DELETE de sus constancias (REQ-BOL-027, lo cierra T2-81).
