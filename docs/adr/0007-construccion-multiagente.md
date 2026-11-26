# 0007. Construcción con agentes: plan raíz en el repo y ciclo por tareas

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

El objetivo es automatizar el desarrollo lo más posible sin perder calidad. En la lectura de los pliegos, 19 agentes en paralelo agotaron el cupo de 5 horas en 25 minutos.

## Opciones consideradas

| Opción                                               | A favor                                                                                  | En contra                                   |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------- |
| A. Backlog en archivos del repo (`plan/tareas/*.md`) | Versionado con el código; sin plataforma extra; los agentes lo actualizan en la misma PR | Sin tablero visual                          |
| B. Linear                                            | Tablero                                                                                  | Conector a autorizar; dos fuentes de verdad |
| C. GitHub Issues                                     | Integrado a las PR                                                                       | Otra fuente de verdad                       |

## Decisión

Opción A, con hasta **6 agentes en paralelo** por tanda (elegido por Lorenzo el 2026-11-26: primero 4, después 6). El ciclo está en [docs/automatizacion.md](../automatizacion.md) y en `.claude/workflows/construir-etapa.js`:

1. Elegir hasta 6 tareas `lista` sin dependencias pendientes y de módulos distintos.
2. Un agente por tarea, cada uno en su worktree y su rama `tarea/<id>`, sigue `/delta4c-dev:feature`: tests del criterio de aceptación primero, después código; pantallas con `impeccable` y `/delta4c-dev:ui`.
3. La compuerta del plugin verifica lint, tipos, límites, tests y e2e; `/delta4c-dev:revision` revisa en contexto limpio.
4. Commit, push y PR contra `desarrollo`. Con CI en verde y sin etiqueta `requiere-humano`, se integra sola.
5. La tarea pasa a `hecha` (o `bloqueada` con motivo) y se toma la siguiente tanda.

`master` (producción) se mueve solo con la PR de cierre de etapa, que aprueba una persona con una demo.

## Consecuencias

- Las decisiones de arquitectura nuevas se abren como ADR `Propuesta` y la tarea queda `bloqueada` hasta que una persona decide.
- Cambios en el adaptador del STC, boletines de vía, migraciones de datos reales y textos con efecto legal llevan la etiqueta `requiere-humano`: no se integran solos aunque CI esté en verde.
- Cuándo revisar: después de medir costo y velocidad al cerrar la etapa 0.
