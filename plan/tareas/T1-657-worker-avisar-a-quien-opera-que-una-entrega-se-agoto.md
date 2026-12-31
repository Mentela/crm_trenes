---
id: T1-657
titulo: Worker: avisar a quien opera que una entrega se agotó
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-656, T1-427, T1-679, T1-689, T1-691]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md) deja registrada la entrega que agotó sus intentos. Falta que alguien se entere sin tener que ir a buscarla.

## Criterio de aceptación

- Una entrega agotada, interna o externa, abre un aviso de operación de `@crm/operacion`: qué suscriptor, qué tipo de evento, desde cuándo y el código del error. Sin datos del evento.
- Varias entregas del mismo suscriptor no abren un aviso cada una (test).
- El aviso se cierra solo cuando no queda ninguna pendiente (test).
- Si el aviso no se puede escribir, el worker sigue y lo reintenta en la vuelta siguiente (test).
- **El aviso de que el worker arrancó sin terminar de registrar las agotadas sale en el log con su texto.** Hoy sale como «falló el despacho de los eventos», porque `AVISOS_DEL_DESPACHADOR` (`apps/worker/src/fallas.ts`) reconoce solo dos textos. Se reconoce por la clase `AvisoDelDespachador` (test con el despachador y el `alFallar` reales).
- La señal de apagado corta la primera revisión: hoy espera unos diez segundos (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- ADR 0024; REQ-PLA-004
- `apps/worker/src/exportacion/` (el aviso de los restos, de [T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md), como ejemplo)

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- `@crm/operacion` no conoce esta clase de aviso: la agrega antes [T1-689](T1-689-operacion-avisar-de-una-entrega-agotada-y-de-una-tarea-diaria-que-no-corrio.md).
- Pedida por la sesión de revisión al leer la PR #651, 2026-12-30.
- Ajustada el 2026-12-31 por [T2-114](T2-114-plan-seguimientos-de-las-pr-663-y-665.md): suma los dos criterios del arranque y espera a [T1-679](T1-679-eventos-ninguna-entrega-agotada-se-pierde-al-arrancar-ni-sale-dos-veces.md) (revisión de la PR #663).
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): espera a T1-689.
- Ajustada el 2026-12-31 por [T2-113](T2-113-plan-enmienda-del-adr-0024-cerrar-un-aviso-porque-se-recupero-el-acceso.md): espera a [T1-691](T1-691-api-los-avisos-que-no-son-de-un-disco-se-listan-y-se-cierran.md), para que la lista de avisos no falle con uno que no conoce.
