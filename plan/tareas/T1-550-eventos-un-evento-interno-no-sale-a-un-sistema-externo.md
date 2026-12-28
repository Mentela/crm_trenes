---
id: T1-550
titulo: Eventos: a un sistema externo sale solo lo declarado externo
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-541]
requisitos: [REQ-PLA-004, REQ-PLA-006]
requiere_humano: true
---

## Objetivo

Todo evento sale por webhook a las suscripciones externas cuyo filtro coincide, y `*` coincide con todos. Así un externo recibiría eventos de cualquier módulo sin que nadie lo haya decidido. Por ejemplo, `sucesos.documento-para-la-cnrt-emitido` se publica al emitir un parte, antes de que el concesionario lo presente. **Tiene que estar antes de dar de alta la primera suscripción externa, de quien sea.**

## Criterio de aceptación

- Un evento se declara externo en su definición, en el contrato del módulo, con su motivo. No se declara en cada llamada a `publicar`, donde se puede olvidar o contradecir.
- Lo que no está declarado externo no sale por webhook, aunque el filtro sea `*`, `modulo.*` o su tipo exacto. Tampoco crea una entrega pendiente.
- Los eventos guardados antes de este cambio cuentan como no declarados: no salen.
- Se comprueba al despachar, antes de enviar y al reencolar: una entrega que ya estuviera en la base, de un evento no declarado, no se manda.
- Los suscriptores internos reciben todo, como hoy.
- Si una suscripción pide por su tipo exacto un evento que no es externo, queda un aviso en el log con el tipo y el id de la suscripción, sin datos del evento y sin repetirlo por cada uno. Con `*` o `modulo.*` no hace falta.
- Los tests existentes que mandan webhooks declaran externos sus eventos al prepararse; sus asserts quedan iguales y la PR nombra cada archivo. Si un assert exige que salga un evento sin declarar, se frena y lo decide la sesión de revisión.
- Si suma una columna a `eventos.outbox`: migración nueva que vale con datos cargados, y grants por columna para `crm_app` y `crm_worker`, con el test de cada rol. Los tests de catálogo se amplían solo con esa columna.
- Tests con PostgreSQL y un receptor HTTP local para los tres filtros: el mismo evento sale declarado y no sale sin declarar. `docs/arquitectura.md` dice, en una línea nueva, cómo se declara. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 9.2.1 inc. 4; ADR 0003; REQ-PLA-004 y REQ-PLA-006.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Hoy ninguna ruta da de alta suscripciones: no sale nada a nadie.
- [T2-86](T2-86-eventos-suscripciones-por-empresa.md) también suma una columna a `eventos.outbox`: la que se integre segunda toma el número de migración siguiente.
- Decidida por la sesión de revisión, 2026-12-28, por delegación. «Interpretación: validar con el asesor». Primero era al revés, declarar los internos (PR #564); se dio vuelta para que ningún módulo quede abierto por olvido. REQ-PLA-004, REQ-PLA-006 y el ADR 0003 no exigen que todo evento salga.
