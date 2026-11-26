---
id: T0-04
titulo: Eventos: outbox, pg-boss y webhooks firmados
etapa: 0
modulo: plataforma/eventos
estado: lista
depende: [T0-02]
requisitos: [REQ-PLA-004]
requiere_humano: false
---

## Objetivo

Paquete `@crm/eventos`: `publicar(trx, evento)` en `eventos.outbox`, despachador con pg-boss hacia suscriptores internos (registrados por módulo) y suscripciones externas con firma HMAC (`x-crm-firma`) y reintentos con backoff. Tipos de evento genéricos: `{id, tipo, version, ocurrido, datos}`.

## Criterio de aceptación

- REQ-PLA-004: el evento existe si y solo si la transacción hace commit
- REQ-PLA-004: un handler interno recibe cada evento una sola vez aunque el despacho se repita (idempotencia por id)
- REQ-PLA-004: la entrega externa lleva firma HMAC verificable y se reintenta ante 5xx
- Los datos marcados como reservados nunca salen en una entrega externa

## Fuentes

- docs/adr/0003
- C:/Users/loren/Proyectos/demo_trenes/api/src/integraciones/despachador.ts y servicio.ts

## Notas

### Plan (variante autónoma: este archivo es la spec)

Paquete `@crm/eventos` en `plataforma/eventos`, con esquema propio `eventos` (migración `db/migraciones/0001-eventos.sql`). Depende de `@crm/db`, `@crm/nucleo`, `kysely` (misma versión que `@crm/db`, para pasarle la transacción a pg-boss) y `pg-boss` 12.38.1.

1. Migración: `eventos.outbox` (id, tipo, versión, ocurrido, datos jsonb, rutas reservadas, `despachado_en`), `eventos.recepciones` (suscriptor + evento: la marca de idempotencia de los handlers internos), `eventos.suscripciones` (webhooks externos con su secreto) y `eventos.entregas` (una por suscripción y evento, única, con estado, intentos y último código).
2. `publicar(trx, evento)`: exige una transacción de Kysely (fuera de una, rechaza) e inserta en el outbox; valida tipo (`modulo.hecho`), versión, datos y rutas reservadas. Tipo genérico `Evento = {id, tipo, version, ocurrido, datos, reservados}`.
3. `quitarReservados(datos, rutas)`: función pura que saca las rutas marcadas (también dentro de listas) antes de cualquier entrega externa.
4. `firmar` / `verificarFirma`: HMAC-SHA256 de `timestamp.cuerpo` en `x-crm-firma` (`sha256=<hex>`), como la demo, con comparación en tiempo constante y tolerancia de timestamp contra repeticiones.
5. Suscripciones externas: `crearSuscripcion` (URL http/https, filtros de tipo; el secreto se devuelve una sola vez) y `cambiarActividad`.
6. `crearDespachador({db, boss, suscriptores, …})`: `despacharOutbox()` toma los eventos pendientes con `for update skip locked`, crea las entregas externas y encola en pg-boss (en la misma transacción, con el adaptador `db` de pg-boss) un trabajo por suscriptor interno y uno por entrega; `procesarInterno()` marca la recepción y corre el handler en una sola transacción (si la recepción ya existe, no lo corre: idempotencia por `evento.id`); `entregar()` envía el webhook firmado fuera de transacción y decide: 2xx entregada, 5xx/408/429/red reintenta (pg-boss con backoff exponencial), otro 4xx o intentos agotados fallida. `iniciar()`/`detener()` para el worker (T0-12).
7. Tests primero, por criterio, con `REQ-PLA-004` en el título: `publicar.test.ts` (commit/rollback/fuera de transacción), `despachador.test.ts` (idempotencia con despacho repetido y concurrente, firma verificable, reintento ante 5xx, reservados que no salen, recorrido completo con pg-boss y un servidor HTTP local), `firma.test.ts` y `reservados.test.ts` (unitarios). Integración contra base efímera real (`crearBaseDePrueba`).

Fuera de alcance: rutas HTTP para administrar suscripciones (T0-11 o el módulo que las exponga), el proceso del worker (T0-12), la auditoría de las altas de suscripciones (T0-03 todavía no existe) y el cifrado del secreto en reposo.
