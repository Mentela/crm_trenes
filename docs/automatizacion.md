# Construcción automatizada con agentes

Cómo se construye el CRM con Claude Code y el plugin **delta4c-dev**, tarea por tarea y etapa por etapa. La decisión está en el [ADR 0007](adr/0007-construccion-multiagente.md).

## Piezas

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Plan raíz | `plan/PLAN.md`, `plan/requisitos/`, `plan/tareas/` | Etapas, requisitos del pliego con id y tareas con estado y dependencias |
| Orquestador | `.claude/workflows/construir-etapa.js` | Elige tareas, reparte agentes, revisa, corrige e integra |
| Decisiones deterministas | `herramientas/tareas.mjs --orquestador`, `herramientas/pr.mjs` (lógica con tests en `lib.mjs`) | Qué tareas se toman, si la etapa terminó, si una PR puede integrarse y qué revisores necesita |
| Estándar | Plugin `delta4c-dev` (skills `feature`, `api`, `ui`, `e2e`, `revision`; agentes revisores) | Cómo se construye y se revisa cada cosa |
| Diseño | Skill `impeccable` | Contexto de diseño (`apps/web/PRODUCT.md`, `DESIGN.md`) y cada pantalla |
| Compuerta | `.claude/delta4c.json` (hooks del plugin) | En sesiones interactivas: no deja terminar sin verificar, e2e y revisión; protege los archivos de control |
| CI | `.github/workflows/ci.yml` | Lint, tipos, límites, trazabilidad, tests con cobertura por archivo y e2e en cada PR |
| Protección de ramas | Rulesets de GitHub + `.github/CODEOWNERS` | El control que no depende de ningún agente (ver abajo) |

## El ciclo de una tanda

```mermaid
flowchart LR
  A[Elegir<br/>tareas.mjs: hasta 6 listas,<br/>etapa en curso, sin PR abierta] --> B[Implementar<br/>un agente por tarea en su worktree<br/>y su base crm_tarea<br/>TDD + pnpm verificar + e2e]
  B --> P[Evaluar PR<br/>pr.mjs]
  P --> C[Revisar en contexto limpio<br/>código + seguridad siempre, UI si hay pantallas]
  C -->|crítico o alto confirmado| D[Corregir y revisar de nuevo]
  D --> E
  C -->|sin graves| E[Integrar de a una<br/>pr.mjs --integrar: commit revisado,<br/>CI verde y merge]
  E -->|no integrable| H[Etiqueta requiere-humano<br/>+ comentario con motivos]
  E --> F{¿Quedan tareas listas?}
  F -->|sí| A
  F -->|etapa completa| G[PR desarrollo → master<br/>con demo, aprueba Lorenzo]
```

1. **Elegir.** `tareas.mjs --orquestador` devuelve hasta 6 tareas `lista`, de la etapa en curso, con dependencias `hecha`, de módulos distintos y sin PR abierta. El JS valida id, archivo, módulo y título antes de usarlos en un prompt.
2. **Implementar.** Un agente por tarea, en su worktree y su rama `tarea/<id>`, con su propia base `crm_<id>` dentro del PostgreSQL compartido. Sigue `delta4c-dev:feature` en modo autónomo: tests del criterio de aceptación primero (nombrando el requisito), código, `pnpm verificar` y e2e en verde. Pantallas con `impeccable` + `delta4c-dev:ui`.
3. **Evaluar.** `herramientas/pr.mjs` corre desde un worktree en `origin/desarrollo` (se niega si su propio código no es el de `desarrollo`). Trae el commit exacto de la PR, arma la lista de archivos con `git diff --no-renames` (un renombre es borrado + alta, sin límite de cantidad), lee la tarea desde `origin/desarrollo` y decide con `evaluarPR()`:
   - **bloquea** si la PR no apunta a `desarrollo`, la rama no es `tarea/<id>`, viene de un fork o borra su tarea;
   - **pide una persona** (comparando rutas sin distinguir mayúsculas) si:
     - la tarea es `requiere_humano` o la PR tiene la etiqueta;
     - toca archivos de control: en la raíz `.claude/`, `.github/`, `herramientas/`, `scripts/`, `infra/`, `package.json`, configs, `docker-compose.yml`, `.env.example`, `.mcp.json`; en cualquier carpeta `CLAUDE*.md`, `AGENTS*.md`, `.claude/`, `.mcp.json`, configs de Biome o Vitest;
     - toca identidad, auditoría o archivos, carpetas ocultas, o dos rutas que solo difieren en mayúsculas;
     - cambia en su tarea algo más que el estado, o la deja con un frontmatter inválido;
     - modifica un ADR existente o agrega uno que no esté en `Propuesta`;
     - en requisitos de otro módulo cambia algo más que el estado de los requisitos que la tarea lista;
     - borra líneas de `docs/arquitectura.md`;
     - en `pnpm-lock.yaml` (comparado parseado, base contra PR) cambia algo fuera del importer de su módulo, modifica entradas existentes o agrega una que no venga del registro de npm, o lo cambia sin el `package.json` del módulo;
     - un `package.json` de módulo (comparado parseado) tiene scripts que corren solos (`pre*`, `post*`, `install`, `prepare`), campos de resolución (`pnpm`, `overrides`…) o especificadores que no son semver ni `workspace:`;
     - algún parche no se puede leer como texto (binario, ausente, duplicado o con retornos de carro sueltos: el diff se parte por línea como git);
     - o se sale de su módulo;
   - decide si hace falta el revisor de UI por los archivos tocados.
4. **Revisar.** `revisor-codigo` y `revisor-seguridad` siempre; `revisor-ui` si hay pantallas. Revisan el **commit exacto** evaluado. Cada hallazgo crítico o alto lo confirma o refuta un segundo agente; si el validador no responde, el hallazgo queda confirmado. Si un revisor no responde, la PR no se integra. Lo medio y bajo queda como comentario en la PR. Una PR de tarea bloqueada (solo la tarea y ADR nuevos) no pasa por revisores, y `pr.mjs` lo comprueba.
5. **Corregir.** Lo grave vuelve al implementador y se revisa una segunda vez. Si sigue habiendo graves, la PR queda para una persona.
6. **Integrar**, de a una PR por vez, con `pr.mjs --integrar --revisado <commit>`: el mismo script vuelve a evaluar, exige que el commit de la PR sea el revisado, espera los jobs `verificar` (y `e2e` si hay web) de la corrida del workflow `ci` sobre ese commit y esa rama (un check con el mismo nombre de otro workflow no cuenta) hasta ~8 min por llamada (el orquestador reintenta mientras CI corre) e integra con squash por la API REST, atado al commit revisado. Todo el acceso a GitHub pasa por `herramientas/github.mjs` (API REST): en las sesiones en la nube, `gh pr` y los demás subcomandos que usan GraphQL dan 403. Si pide una persona, pone la etiqueta `requiere-humano` y comenta los motivos él mismo. Ningún agente decide ni transcribe si algo se integra. Si hay conflictos, un agente mergea `desarrollo` en la rama dentro de la cola de integración y la PR **se vuelve a revisar**. Si CI falla, vuelve al implementador con la falla y se revisa de nuevo.
7. **Siguiente tanda** hasta que no queden tareas listas. Si la etapa terminó, abre la PR `desarrollo → master` con la etiqueta `requiere-humano`.

Una tarea que necesita una decisión de arquitectura o que falla 3 veces la verificación termina igual en una PR, con la tarea en `bloqueada`, el motivo y, si corresponde, un ADR `Propuesta`. Esa PR solo puede traer la tarea y el ADR.

**Falsos positivos conocidos (fallan del lado seguro: piden una persona).** Agregar una dependencia que es peer opcional de otra ya instalada reescribe snapshots existentes del lockfile (y a veces el importer raíz), y `pr.mjs` lo trata como un cambio de entradas existentes. Esa PR queda para revisión humana. Si pasa seguido, la regla se puede afinar para comparar ignorando el sufijo de peers.

## Cómo se corre

En una sesión de Claude Code abierta en este repo:

```text
Corré el workflow construir-etapa
```

Parámetros opcionales: `{ "max": 6, "tandas": 2 }` (max entre 1 y 6). Para seguir el avance: `/workflows`. Una corrida cortada por límite de uso se retoma con el mismo workflow: lo integrado ya figura `hecha` en `desarrollo` y lo que tiene PR abierta no se vuelve a tomar.

**No correr dos orquestadores a la vez**: mientras un agente implementa y todavía no abrió su PR, otra corrida podría tomar la misma tarea.

## Ramas

| Rama | Quién escribe | Cómo |
| --- | --- | --- |
| `master` | Solo una persona | PR de cierre de etapa, con demo |
| `desarrollo` | El orquestador | PR por tarea con CI en verde y evaluación de `pr.mjs` |
| `tarea/<id>` | Un agente | Su worktree |

## Protección en GitHub (pendiente de configurar)

**Estado al 2026-11-26:** `desarrollo` ya es la rama por defecto. Los rulesets y la protección de ramas **no están disponibles**: el repo es privado y está en una cuenta personal con plan gratuito, y la API responde «Upgrade to GitHub Pro or make this repository public». Para tenerlos hace falta GitHub Pro en la cuenta de Mentela o pasar el repo a una organización con plan Team. Hacerlo público no corresponde (análisis de pliegos y producto comercial). Mientras tanto, los únicos controles son `pr.mjs`, los permisos `deny` y la compuerta del plugin: alcanzan contra errores, no contra un agente que use la cuenta de forma directa.

**Orden necesario:** primero la identidad propia de los agentes y después las aprobaciones. GitHub no deja que el autor de una PR la apruebe; si los agentes abren las PR con la cuenta de Lorenzo, una regla que pida su aprobación las bloquea todas.

Los prompts y `pr.mjs` hacen que el orquestador no integre lo que no debe, pero el control de fondo tiene que estar en GitHub, donde un agente no lo puede saltear:

1. **Identidad propia para los agentes**: una cuenta bot o una GitHub App con permiso de escritura y sin bypass. Mientras los agentes usen la cuenta de Lorenzo (administrador), los rulesets no los frenan.
2. **Ruleset en `master`**: PR obligatoria con 1 aprobación de code owner, descartar aprobaciones al haber push nuevo, aprobación del último push, check `verificar` obligatorio, sin bypass, sin push forzado ni borrado.
3. **Ruleset en `desarrollo`**: PR obligatoria, check `verificar` obligatorio, revisión de code owner obligatoria (así `.github/CODEOWNERS` hace que las rutas de control y el esqueleto sensible pasen por una persona), sin push forzado ni borrado. `e2e` se suma como obligatorio cuando exista `apps/web`.
4. **`desarrollo` como rama por defecto**, para que una PR sin `--base` no apunte a `master`.
5. **Ruleset en `tarea/*`**: sin push forzado. Así un agente no puede reescribir la rama de otra tarea ya revisada (igual `pr.mjs` exige que el commit integrado sea el revisado).

## Problema conocido del plugin delta4c-dev 0.2.0 en Windows

El hook post-edición arma el chequeo rápido con la ruta entre comillas simples y lo ejecuta con shell; en Windows (`cmd.exe`) esas comillas no protegen, y un archivo con `&` o `|` en el nombre ejecutaría comandos fuera del sandbox. Por eso `.claude/delta4c.json` no configura `chequeoRapido`; Biome corre igual en `pnpm verificar` y en CI. Hay que reportarlo en `delta4c/claude-plugins`: ejecutar el comando sin shell (argv separado) o rechazar rutas con `&|<>^%!"` en win32.

## Decisiones humanas (el sistema se detiene)

**Delegación vigente (Lorenzo, 2026-11-26):** las PRs `requiere-humano` las integra la sesión principal de Claude Code que coordina el orquestador, no los agentes del ciclo. Antes de integrar cada una, la sesión corre una revisión adversarial independiente (código y seguridad, cada hallazgo grave verificado por un segundo agente) y le informa a Lorenzo qué integró y por qué. Lorenzo puede retomar la aprobación en cualquier momento. La PR de cierre de etapa a `master` y el pase a producción siguen siendo de Lorenzo.

- Aceptar o rechazar cada ADR `Propuesta` y desbloquear la tarea.
- PR con `requiere-humano`: tareas marcadas (auditoría, identidad, archivos, planificación de etapas, STC, boletines de vía, migración de datos reales, textos con efecto legal), cambios en archivos de control, PR fuera de su módulo o con graves sin resolver.
- Aprobar el cierre de etapa (PR a `master`) con una demo.
- Pasar a producción.

## Costo

Medirlo al cerrar la etapa 0, con `/usage` y el historial de `/workflows`, antes de proyectarlo al resto. Por tarea: 1 implementador, 1 evaluación, 2-3 revisores (más validadores y una segunda ronda si hay graves), 1 integrador. Palancas: `max` y `tandas` más bajos, specs más cortas, Sonnet para implementar (`model` en el workflow).
