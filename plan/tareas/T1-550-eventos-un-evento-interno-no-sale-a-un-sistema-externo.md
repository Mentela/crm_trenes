---
id: T1-550
titulo: Eventos: un evento interno no sale a un sistema externo
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-541]
requisitos: [REQ-PLA-004, REQ-PLA-006]
requiere_humano: true
---

## Objetivo

Todo evento sale por webhook a las suscripciones externas cuyo filtro coincide, y `*` coincide con todos. Hay eventos que un externo no tiene que recibir: `sucesos.documento-para-la-cnrt-emitido` se publica al emitir un parte, antes de que el concesionario lo presente. **Tiene que estar antes de dar de alta la primera suscripción externa, de quien sea.**

## Criterio de aceptación

- Quien publica un evento lo puede declarar interno, y eso queda guardado con el evento. Sin declararlo, todo sigue como hoy.
- Un evento interno no sale por webhook aunque el filtro sea `*`, `modulo.*` o su tipo exacto. Tampoco crea una entrega pendiente.
- Se vuelve a comprobar antes de enviar y al reencolar: una entrega de un evento interno que ya estuviera en la base no se manda.
- Los suscriptores internos lo reciben como siempre.
- Si suma una columna a `eventos.outbox`: migración nueva que vale con datos cargados, y grants por columna para `crm_app` y `crm_worker`, con el test de cada rol. Los tests de catálogo se amplían solo con esa columna.
- Tests con PostgreSQL y un receptor HTTP local para los tres filtros. `docs/arquitectura.md` dice, en una línea nueva, cómo se declara. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 9.2.1 inc. 4; ADR 0003; REQ-PLA-004 y REQ-PLA-006.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Hoy ninguna ruta da de alta suscripciones: no sale nada a nadie.
- [T2-86](T2-86-eventos-suscripciones-por-empresa.md) también suma una columna a `eventos.outbox`: la que se integre segunda toma el número de migración siguiente.
- Decidida por la sesión de revisión en la PR #564, 2026-12-28, por delegación. «Interpretación: validar con el asesor».
