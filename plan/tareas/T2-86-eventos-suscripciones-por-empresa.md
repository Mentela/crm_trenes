---
id: T2-86
titulo: Eventos: suscripciones externas por empresa destinataria y empresa dueña en el sobre del evento
etapa: 2
modulo: plataforma/eventos
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Que una suscripción externa de `@crm/eventos` pueda pertenecer a una empresa (un operador) y reciba solo los eventos de esa empresa, para que tráfico le mande a cada operador sus datos por webhook (T2-26) sin entregarle los de los demás. Hoy las suscripciones filtran solo por tipo y el sobre del evento no dice de qué empresa son los datos.

## Criterio de aceptación

- `NuevoEvento` y `Evento` suman `empresa` opcional (la empresa dueña de los datos); `publicar` la valida (texto no vacío) y la guarda en el outbox; los handlers internos la reciben (test REQ-PLA-004).
- `NuevaSuscripcion` y `Suscripcion` suman `empresa` opcional; no cambia después del alta (`cambiarActividad` no la toca y la base rechaza el UPDATE de la columna). Una suscripción sin empresa (los sistemas del concesionario, como hasta ahora) recibe todos los eventos que coinciden con sus tipos (test REQ-PLA-004).
- Al despachar, una suscripción con empresa recibe un evento solo si su tipo coincide y su `empresa` es la misma; un evento sin empresa nunca va a una suscripción con empresa. `entregar` lo vuelve a comprobar antes de enviar y, si no coincide, marca la entrega fallida sin enviarla. La entrega externa lleva `empresa` en el cuerpo firmado y sigue sin los datos reservados (test REQ-PLA-006).
- Test de integración con dos suscripciones de empresas distintas con el filtro `*` y un receptor HTTP local: cada una recibe solo los eventos de su empresa, ninguna recibe los eventos sin empresa y la suscripción sin empresa recibe todos (test REQ-PLA-006).
- Suma `obtenerSuscripcion(db, id)` y `listarSuscripciones(db, { empresa })`, que devuelven la suscripción con su empresa y nunca el secreto, para que un módulo la cargue y llame `exigir` antes de pausarla o mostrarla (test).
- Los cambios de esquema van en una migración nueva (`0002-…sql`): columnas `empresa` en `eventos.outbox` y en `eventos.suscripciones`, con índice en la de suscripciones; la `0001` no se edita.
- Documenta en `docs/arquitectura.md`, en la sección de eventos, cómo publicar un evento para una empresa y cómo da de alta un módulo la suscripción de un operador.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md) (REQ-PLA-004 y REQ-PLA-006, ya `hecho`: los tests los nombran y siguen en `hecho`)
- Técnico 9.2.1 inc. 4 y 9.3.1; contrato 7.2.10.2
- [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md): extiende el sobre del evento sin cambiar la decisión, como `reservados` (T0-04). Si hace falta otra cosa (por ejemplo, filtrar por línea o un canal distinto del webhook), se escribe un ADR `Propuesta` y la tarea pasa a `bloqueada`.

## Notas

- Creada en la revisión de la PR #53 (T0-31): T2-26 mandaba a cada operador sus datos por webhook, pero las suscripciones solo filtraban por tipo y el sobre no llevaba empresa, así que un operador suscripto habría recibido los datos de todos. T2-26 depende de esta tarea.
