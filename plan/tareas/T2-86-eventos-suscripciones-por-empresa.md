---
id: T2-86
titulo: Eventos: suscripciones externas por empresa destinataria y empresa dueña en el sobre del evento
etapa: 2
modulo: plataforma/eventos
estado: lista
depende: [T1-248, T1-550]
requisitos: []
requiere_humano: true
---

## Objetivo

Que una suscripción externa de `@crm/eventos` pueda pertenecer a una empresa (un operador) y reciba solo los eventos de esa empresa, para que tráfico le mande a cada operador sus datos por webhook (T2-26) sin entregarle los de los demás. Hoy las suscripciones filtran solo por tipo y el sobre del evento no dice de qué empresa son los datos.

## Criterio de aceptación

- `NuevoEvento` y `Evento` suman `empresa` opcional (la empresa dueña de los datos); `publicar` la valida (texto no vacío) y la guarda en el outbox; los handlers internos la reciben (test REQ-PLA-004).
- `NuevaSuscripcion` y `Suscripcion` suman `empresa` opcional; no cambia después del alta (`cambiarActividad` no la toca y la base rechaza el UPDATE de la columna). Una suscripción sin empresa (los sistemas del concesionario, como hasta ahora) recibe todos los eventos externos que coinciden con sus tipos (test REQ-PLA-004). Uno que no está declarado externo ([T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md)) no sale, aunque coincida la empresa.
- Al despachar, una suscripción con empresa recibe un evento solo si su tipo coincide y su `empresa` es la misma; un evento sin empresa nunca va a una suscripción con empresa. `entregar` lo vuelve a comprobar antes de enviar y, si no coincide, marca la entrega fallida sin enviarla. La entrega externa lleva `empresa` en el cuerpo firmado y sigue sin los datos reservados (test REQ-PLA-006).
- Test de integración con dos suscripciones de empresas distintas con el filtro `*` y un receptor HTTP local: cada una recibe solo los eventos de su empresa, ninguna recibe los eventos sin empresa y la suscripción sin empresa recibe todos los externos (test REQ-PLA-006).
- Suma `obtenerSuscripcion(db, id)` y `listarSuscripciones(db, { empresa })`, que devuelven la suscripción con su empresa y nunca el secreto, para que un módulo la cargue y llame `exigir` antes de pausarla o mostrarla (test).
- Los cambios de esquema van en una migración nueva, con el **siguiente número libre** de `plataforma/eventos/db/migraciones/` al momento de tomar la tarea (la `0002` ya la usa T1-227 y T1-248 suma las suyas): columnas `empresa` en `eventos.outbox` y en `eventos.suscripciones`, con índice en la de suscripciones; las migraciones aplicadas no se editan.
- **Grants de las columnas nuevas, por columna, como T1-227 y T1-248** (ADR 0011 y ADR 0018: `grant … (columnas) on … to …` explícito, sin `otorgar_por_defecto_a_app` ni privilegios por defecto): INSERT de `eventos.outbox.empresa` a `crm_app` (sin él, `publicar` como `crm_app` da 42501) y SELECT de `eventos.outbox.empresa` y de `eventos.suscripciones.empresa` a `crm_worker` (los leen el despachador y `entregar`; sin él dan 42501). Si `crearSuscripcion`, `obtenerSuscripcion` o `listarSuscripciones` corren con un rol de la aplicación, cada columna que lean o escriban lleva su grant explícito y el test lo prueba con ese rol; nunca SELECT de `secreto` a `crm_app`. Los tests de catálogo de T1-227 y T1-248 (listas cerradas) se amplían con estas columnas y nada más, y la PR lo explica. Test con la credencial de cada rol: `crm_app` publica con empresa, `crm_worker` despacha y entrega con empresa, y lo demás sigue dando 42501.
- Documenta en `docs/arquitectura.md`, en la sección de eventos, cómo publicar un evento para una empresa y cómo da de alta un módulo la suscripción de un operador.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md) (REQ-PLA-004 y REQ-PLA-006, ya `hecho`: los tests los nombran y siguen en `hecho`)
- Técnico 9.2.1 inc. 4 y 9.3.1; contrato 7.2.10.2
- [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md): extiende el sobre del evento sin cambiar la decisión, como `reservados` (T0-04). Si hace falta otra cosa (por ejemplo, filtrar por línea o un canal distinto del webhook), se escribe un ADR `Propuesta` y la tarea pasa a `bloqueada`.

## Notas

- **Humana desde el 2026-12-09** (revisión de la PR #252, por delegación de Lorenzo): depende de hecho de T1-227 y T1-248 (humanas, sin integrar). Sus columnas nuevas chocan con los grants por columna de `crm_app` y `crm_worker` (sin grant, el INSERT de `empresa` como `crm_app` y su SELECT como `crm_worker` dan 42501), con el número de migración `0002` (lo usa T1-227) y con los tests de catálogo de listas cerradas, que esta tarea amplía. Depende de T1-248, que ya depende de T1-227. Como una automática no puede depender de una humana (ADR 0012, «Contexto», punto 1; T0-30, criterio 9), pasa a humana, y con ella T2-26, que depende de esta.
- Creada en la revisión de la PR #53 (T0-31): T2-26 mandaba a cada operador sus datos por webhook, pero las suscripciones solo filtraban por tipo y el sobre no llevaba empresa, así que un operador suscripto habría recibido los datos de todos. T2-26 depende de esta tarea.
