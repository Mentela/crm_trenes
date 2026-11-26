# 0006. Calidad: herramientas y compuertas

Estado: Propuesta (se acepta al integrar la PR del plan raíz) · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

Buena parte del código lo escriben agentes. La calidad tiene que salir de controles automáticos que no se pueden saltear, no de la buena voluntad.

## Decisión

| Control                                       | Herramienta                                            | Dónde                                    |
| --------------------------------------------- | ------------------------------------------------------ | ---------------------------------------- |
| Formato y lint                                | Biome                                                  | `chequeoRapido` al editar, compuerta, CI |
| Tipos                                         | `tsc --noEmit` por paquete, modo `strict`              | Compuerta, CI                            |
| Límites entre módulos                         | `herramientas/limites.mjs`                             | Compuerta, CI                            |
| Tests unitarios, de integración y de contrato | Vitest, PostgreSQL real                                | Compuerta, CI                            |
| Cobertura ≥ 80% (ramas ≥ 75%)                 | Vitest coverage por archivo                            | CI                                       |
| Trazabilidad requisito → test                 | `herramientas/trazabilidad.mjs`                        | Compuerta, CI                            |
| E2E                                           | Playwright                                             | Compuerta si se tocan pantallas, CI      |
| Revisión en contexto limpio                   | `/delta4c-dev:revision` (código, seguridad, UI)        | Obligatoria en cambios de 40+ líneas     |
| Tests que no se aflojan                       | `assert-skip-check.sh` en pre-commit                   | lefthook                                 |
| Rendimiento                                   | Consultas nuevas < 300 ms con datos de las tres líneas | Tests de integración con datos sembrados |

La compuerta del plugin delta4c-dev (`.claude/delta4c.json`) impide que un agente cierre una tarea sin estos controles en verde.

## Consecuencias

- Si un control falla tres veces seguidas sobre la misma tarea, la tarea pasa a `bloqueada` y espera a una persona.
- Cuándo revisar: si la compuerta tarda más de 5 minutos por tarea.
