---
id: T2-98
titulo: Worker: registrar el suscriptor de las precauciones de la red
etapa: 2
modulo: apps/worker
estado: lista
depende: [T2-01]
requisitos: []
requiere_humano: true
---

## Objetivo

[T2-01](T2-01-red-ferroviaria-velocidad-y-carga-vigentes.md) deja listo el suscriptor que guarda en la red las precauciones que publica boletines, pero no lo registra en el worker, porque eso cambia un test de otro paquete. Sin registrarlo, los eventos no llegan.

## Criterio de aceptación

- El worker registra el suscriptor que exporta la red ferroviaria, en `apps/worker/src/registro.ts`.
- `composicion.test.ts` suma su nombre a la lista y ajusta la cantidad. La nota explica por qué no es un assert aflojado: la lista sigue siendo exacta.
- Un evento real recorre todo el camino: se publica en el outbox, el worker lo despacha y la precaución queda guardada en la red (test de integración contra la base real, visto en rojo antes de registrarlo). Un segundo despacho del mismo evento no cambia nada.
- `pnpm verificar` en verde.

## Fuentes

- [ADR 0003](../../docs/adr/0003-outbox-y-trabajos-en-postgres.md); [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md)
- Técnico anexo III y 25.2.14.2

## Notas

- **Va antes de [T2-83](T2-83-api-montar-boletines-y-stc.md),** que monta boletines en la API. Un evento publicado antes de registrar el suscriptor no le llega nunca.
- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 11 (Asserts cambiados en tests existentes).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, en la revisión de la PR #625.
