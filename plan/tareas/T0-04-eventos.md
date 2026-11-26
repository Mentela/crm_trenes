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

- (sin notas)
