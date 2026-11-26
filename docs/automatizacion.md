# Construcción automatizada con agentes

Cómo se construye el CRM con Claude Code y el plugin **delta4c-dev**, tarea por tarea y etapa por etapa. La decisión está en el [ADR 0007](adr/0007-construccion-multiagente.md).

## Piezas

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Plan raíz | `plan/PLAN.md`, `plan/requisitos/`, `plan/tareas/` | Etapas, requisitos del pliego con id y tareas con estado y dependencias |
| Orquestador | `.claude/workflows/construir-etapa.js` | Elige tareas, reparte agentes, revisa, corrige e integra |
| Estándar | Plugin `delta4c-dev` (skills `feature`, `api`, `ui`, `e2e`, `revision`; agentes revisores) | Cómo se construye y se revisa cada cosa |
| Diseño | Skill `impeccable` | Contexto de diseño (`apps/web/PRODUCT.md`, `DESIGN.md`) y cada pantalla |
| Compuerta | `.claude/delta4c.json` (hooks del plugin) | En sesiones interactivas, no deja terminar sin verificar, e2e y revisión |
| CI | `.github/workflows/ci.yml` | Lint, tipos, límites, trazabilidad, tests con cobertura y e2e en cada PR |
| Herramientas | `herramientas/` | `pnpm limites`, `pnpm trazabilidad`, `pnpm tareas` |

## El ciclo de una tanda

```mermaid
flowchart LR
  A[Elegir hasta 4 tareas listas<br/>de módulos distintos] --> B[Implementar<br/>un agente por tarea en su worktree<br/>TDD + pnpm verificar + e2e]
  B --> C[Revisar en contexto limpio<br/>código · seguridad · UI]
  C -->|crítico o alto confirmado| D[Corregir]
  D --> E
  C -->|sin graves| E[Integrar de a una<br/>CI verde → merge a desarrollo]
  E -->|requiere-humano| H[Espera a una persona]
  E --> F{¿Quedan tareas listas?}
  F -->|sí| A
  F -->|etapa completa| G[PR desarrollo → master<br/>con demo, aprueba Lorenzo]
```

1. **Elegir.** Un agente lee `plan/tareas` en `origin/desarrollo` (`pnpm tareas --tanda 4 --json`) y devuelve hasta 4 tareas `lista` con dependencias `hecha`, de módulos distintos.
2. **Implementar.** Un agente por tarea, cada uno en su worktree y su rama `tarea/<id>`. Sigue `delta4c-dev:feature` en modo autónomo: tests del criterio de aceptación primero (nombrando el requisito), código, `pnpm verificar` y e2e en verde. Pantallas con `impeccable` + `delta4c-dev:ui`. Abre la PR contra `desarrollo` con la evidencia.
3. **Revisar.** Los agentes `revisor-codigo` (siempre), `revisor-seguridad` (si toca auth, endpoints, SQL, archivos, integraciones o dependencias) y `revisor-ui` (si toca pantallas) leen el diff sin el contexto del autor. Cada hallazgo crítico o alto lo confirma o refuta un segundo agente.
4. **Corregir.** Lo grave confirmado vuelve al implementador, que corrige con test y vuelve a verificar.
5. **Integrar.** De a una PR por vez, para no pisarse: resuelve conflictos de `pnpm-lock.yaml` y del plan, espera CI y hace merge a `desarrollo`. Las PR con etiqueta `requiere-humano` quedan abiertas.
6. **Siguiente tanda** hasta que no queden tareas listas. Si la etapa terminó, abre la PR `desarrollo → master` con la etiqueta `requiere-humano`.

Una tarea que necesita una decisión de arquitectura o que falla 3 veces la verificación termina igual en una PR, pero con la tarea en `bloqueada`, el motivo y, si corresponde, un ADR `Propuesta`. Así el plan siempre refleja la realidad.

## Cómo se corre

En una sesión de Claude Code abierta en este repo:

```text
Corré el workflow construir-etapa
```

Parámetros opcionales: `{ "max": 4, "tandas": 2 }` (tareas por tanda y tandas por corrida). Para seguir el avance: `/workflows`. Una corrida cortada por límite de uso se retoma con el mismo workflow: las tareas ya integradas figuran `hecha` en `desarrollo` y no se repiten.

**No correr dos orquestadores a la vez**: el estado `en-curso` no se publica en `desarrollo` hasta que la PR se integra.

## Ramas

| Rama | Quién escribe | Cómo |
| --- | --- | --- |
| `master` | Solo una persona | PR de cierre de etapa, con demo |
| `desarrollo` | El orquestador | PR por tarea con CI en verde |
| `tarea/<id>` | Un agente | Su worktree |

## Decisiones humanas (el sistema se detiene)

- Aceptar o rechazar cada ADR `Propuesta` y desbloquear la tarea.
- Aprobar el cierre de etapa (PR a `master`) con una demo.
- PR con `requiere-humano`: adaptador del STC, boletines de vía, migración de datos reales, textos con efecto legal (plantillas de informes a la CNRT, actas, descargos).
- Pasar a producción.

## Costo

Medirlo al cerrar la etapa 0, con `/usage` y el historial de `/workflows`, antes de proyectarlo al resto. Palancas: menos agentes por tanda, `tandas: 1` por corrida, specs más cortas, Sonnet para implementar.
