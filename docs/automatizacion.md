# Construcción automatizada con agentes

Cómo se construye el CRM con Claude Code y el plugin **delta4c-dev**, tarea por tarea y etapa por etapa. La decisión está en el [ADR 0007](adr/0007-construccion-multiagente.md).

**La regla en una línea:** integrar a `desarrollo` se puede deshacer, así que no espera a una persona; lo sensible se revisa más, se integra y se anota en [`plan/revision-final.md`](../plan/revision-final.md). Pasar a `master` o a producción no se deshace igual, así que ahí una persona revisa ese registro.

## Qué se integra, qué se anota y qué frena

| Nivel | Qué entra | Qué pasa |
| --- | --- | --- |
| **Común** | Todo lo que no está en las otras dos filas | Se revisa y se integra |
| **Sensible** | La migración de datos reales (código y prueba en seco, con respaldo verificado y sobre una copia); efecto legal (actas, inventario, plazos con multa, lo que lee la CNRT o la AC); datos personales (Ley 25.326); STC y boletines de vía; identidad, auditoría y archivos; configuración que producción necesita para arrancar; cambios en asserts de tests existentes, sin aflojarlos; ADR decididos por delegación | Se revisa más, se integra **y se anota** para la revisión final |
| **Frena** | PR `desarrollo → master` y pase a producción; archivos de control, este documento, `plan/PLAN.md` y los ADR 0006 y 0007; una PR que se sale de su módulo; datos reales en el repo; credenciales y secretos; ejecutar cualquier cosa en producción; una PR con un hallazgo crítico o alto sin resolver, sin revisión independiente completa o con CI en rojo; un test aflojado | Espera a una persona |

- **Marca de la tarea.** `requiere_humano: true` en el frontmatter quiere decir **sensible**: el nombre se conserva para no tocar todas las tareas. Lo que frena no depende de la marca: lo decide lo que toca la PR.
- **No se contagia.** Una tarea no es sensible solo porque depende de una que lo es. La dependencia ya está integrada y anotada; se mira lo que toca la tarea nueva. Reemplaza la instrucción 9 de T0-30.
- **Ante la duda, sensible.** Anotar cuesta un párrafo.

### La revisión de lo sensible

1. Dos revisores en contexto limpio (código y seguridad; UI si hay pantallas), sobre el commit exacto. No los corre quien implementó.
2. Un segundo agente confirma o refuta cada hallazgo crítico o alto. Lo confirmado se corrige en la misma PR y se vuelve a revisar.
3. Si la interpretación del pliego no es clara, se toma la más exigente con el concesionario y la más reversible, y se anota.
4. La sesión de revisión contesta «apta <sha>» sobre el commit exacto. Si la cabeza cambia, hace falta otro.
5. Integra la sesión principal, solo con ese «apta» y el CI en verde. Nunca el agente que implementó.

### Cómo se anota

Quien implementa agrega esta sección a su archivo de tarea, en la misma PR. Va ahí y no en un archivo común para que dos PR en paralelo no choquen:

```markdown
## Para la revisión final

- **Tema:** plazos con multa
- **Prioridad:** alta
- **Qué cambió:** un envío retroactivo cuenta recién cuando otro usuario lo aprueba.
- **Por qué es sensible:** define si se cumplió el plazo de 24 h (contrato 24.3.1; multa del anexo IV 5.5).
- **Qué mirar:** si está bien que apruebe el Jefe de UP. Se ve en el detalle del suceso, reloj «hecho relevante».
- **Si está mal:** se cambia el cargo en `validarQuienFirma`; lo ya aprobado queda en el historial.
```

- **Prioridad alta:** si está mal, hay multa, pérdida de un derecho, datos personales expuestos o riesgo en la operación. **Media:** lo demás.
- **Qué mirar** es una pregunta que se contesta sin leer el código.
- Los revisores controlan que la sección esté y diga la verdad. Sin ella, una PR sensible no se integra.

La PR de plan de cada tanda pasa esas secciones a [`plan/revision-final.md`](../plan/revision-final.md), ordenadas por tema. Las decisiones por delegación, lo que se consulta al asesor y los cambios de control siguen en [`plan/handoff-cierre.md`](../plan/handoff-cierre.md).

### Cuándo se revisa

- **Antes de cada PR `desarrollo → master`:** lo de prioridad alta de esa etapa. No se puede dejar todo para el final del proyecto, porque la etapa 1 entra en uso años antes que la 5.
- **Al cierre del proyecto:** lo de prioridad media y lo que quedó pendiente.
- STC y boletines de vía no llegan a producción sin que una persona los revise.
- Cada fila se marca `ok`, `corregir` (abre una tarea) o `consultar` (va al asesor), con nombre y fecha.

### Vigencia

Decidido por Lorenzo el 2026-12-22. Reemplaza la delegación del 2026-11-26 y la regla de no integrar nunca una PR `requiere-humano`. **Rige desde que se integra T1-374, que lo aplica en los controles.** Hasta entonces, las PR sensibles las integra Lorenzo.

- `herramientas/pr.mjs` comprueba que una PR sensible traiga la sección con sus campos, le pone la etiqueta `sensible` y la integra. La etiqueta `requiere-humano` queda para lo que frena.
- Una PR de plan puede traer su propia tarea nueva, si es de `plan/tareas`, `requiere_humano: true`, `hecha` y sin requisitos, y tocar `plan/decisiones.md`, `plan/handoff-cierre.md` y `plan/revision-final.md`. Las demás tareas tienen que existir antes en `desarrollo`.
- Sacarle la marca de sensible a una tarea lo decide una persona.
- El script no ve datos reales, credenciales ni asserts cambiados, ni si lo anotado es verdad: eso lo controlan los revisores.
- En `plan/revision-final.md`, la columna «Revisado» la completa solo una persona.

## Piezas

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Plan raíz | `plan/PLAN.md`, `plan/requisitos/`, `plan/tareas/` | Etapas, requisitos del pliego con id y tareas con estado y dependencias |
| Orquestador | `.claude/workflows/construir-etapa.js` | Elige tareas, reparte agentes, revisa, corrige e integra |
| Decisiones deterministas | `herramientas/tareas.mjs --orquestador`, `herramientas/pr.mjs` (lógica con tests en `lib.mjs`) | Qué tareas se toman, si la etapa terminó, si una PR puede integrarse y qué revisores necesita |
| Estándar | Plugin `delta4c-dev` (skills `feature`, `api`, `ui`, `e2e`, `revision`; agentes revisores) | Cómo se construye y se revisa cada cosa |
| Diseño | Skill `impeccable` | Contexto de diseño (`apps/web/PRODUCT.md`, `DESIGN.md`) y cada pantalla |
| Compuerta | `.claude/delta4c.json` (hooks del plugin) | En sesiones interactivas: no deja terminar sin verificar, e2e y revisión; protege los archivos de control |
| Registro de lo sensible | `plan/revision-final.md` | Lo que se integró y una persona tiene que mirar antes de `master` o al cierre |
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
  E -->|frena| H[Etiqueta requiere-humano<br/>+ comentario con motivos]
  E -->|sensible| N[Se integra y se anota<br/>plan/revision-final.md]
  N --> F
  E -->|común| F{¿Quedan tareas listas?}
  F -->|sí| A
  F -->|etapa completa| G[PR desarrollo → master<br/>con demo y lo sensible revisado,<br/>aprueba Lorenzo]
```

1. **Elegir.** `tareas.mjs --orquestador` devuelve hasta 6 tareas `lista`, de la etapa en curso, con dependencias `hecha`, de módulos distintos y sin PR abierta. El JS valida id, archivo, módulo y título antes de usarlos en un prompt.
2. **Implementar.** Un agente por tarea, en su worktree y su rama `tarea/<id>`, con su propia base `crm_<id>` dentro del PostgreSQL compartido. Sigue `delta4c-dev:feature` en modo autónomo: tests del criterio de aceptación primero (nombrando el requisito), código, `pnpm verificar` y e2e en verde. Pantallas con `impeccable` + `delta4c-dev:ui`.
3. **Evaluar.** `herramientas/pr.mjs` corre desde un worktree en `origin/desarrollo` (se niega si su propio código no es el de `desarrollo`). Trae el commit exacto de la PR, arma la lista de archivos con `git diff --no-renames` (un renombre es borrado + alta, sin límite de cantidad), lee la tarea desde `origin/desarrollo` y decide con `evaluarPR()`:
   - **bloquea** si la PR no apunta a `desarrollo`, la rama no es `tarea/<id>`, viene de un fork o borra su tarea;
   - **pide una persona** (comparando rutas sin distinguir mayúsculas) si:
     - la PR tiene la etiqueta `requiere-humano`;
     - toca archivos de control: en la raíz `.claude/`, `.github/`, `herramientas/`, `scripts/`, `infra/`, `package.json`, configs, `docker-compose.yml`, `.env.example`, `.mcp.json`; en cualquier carpeta `CLAUDE*.md`, `AGENTS*.md`, `.claude/`, `.mcp.json`, configs de Biome o Vitest;
     - toca carpetas ocultas, o dos rutas que solo difieren en mayúsculas;
     - cambia en su tarea algo más que el estado, o la deja con un frontmatter inválido;
     - modifica un ADR existente o agrega uno que no esté en `Propuesta` (una PR de plan sí puede decidir uno que seguía en `Propuesta`);
     - en requisitos de otro módulo cambia algo más que el estado de los requisitos que la tarea lista;
     - borra líneas de `docs/arquitectura.md`;
     - en `pnpm-lock.yaml` (comparado parseado, base contra PR) cambia algo fuera del importer de su módulo, modifica entradas existentes o agrega una que no venga del registro de npm, o lo cambia sin el `package.json` del módulo;
     - un `package.json` de módulo (comparado parseado) tiene scripts que corren solos (`pre*`, `post*`, `install`, `prepare`), campos de resolución (`pnpm`, `overrides`…) o especificadores que no son semver ni `workspace:`;
     - algún parche no se puede leer como texto (binario, ausente, duplicado o con retornos de carro sueltos: el diff se parte por línea como git);
     - o se sale de su módulo;
   - la marca **sensible** si la tarea es `requiere_humano` o toca identidad, auditoría o archivos, y **bloquea** si le falta algo de la sección «Para la revisión final»;
   - decide si hace falta el revisor de UI por los archivos tocados.
4. **Revisar.** `revisor-codigo` y `revisor-seguridad` siempre; `revisor-ui` si hay pantallas. Revisan el **commit exacto** evaluado. Cada hallazgo crítico o alto lo confirma o refuta un segundo agente; si el validador no responde, el hallazgo queda confirmado. Si un revisor no responde, la PR no se integra. Lo medio y bajo queda como comentario en la PR. Una PR de tarea bloqueada (solo la tarea y ADR nuevos) no pasa por revisores, y `pr.mjs` lo comprueba.
5. **Corregir.** Lo grave vuelve al implementador y se revisa una segunda vez. Si sigue habiendo graves, la PR queda para una persona.
6. **Integrar**, de a una PR por vez, con `pr.mjs --integrar --revisado <commit>`: el mismo script vuelve a evaluar, exige que el commit de la PR sea el revisado, espera los jobs `verificar` (y `e2e` si hay web) de la corrida del workflow `ci` sobre ese commit y esa rama (un check con el mismo nombre de otro workflow no cuenta) hasta ~8 min por llamada (el orquestador reintenta mientras CI corre) e integra con squash por la API REST, atado al commit revisado. Todo el acceso a GitHub pasa por `herramientas/github.mjs` (API REST): en las sesiones en la nube, `gh pr` y los demás subcomandos que usan GraphQL dan 403. Si pide una persona, pone la etiqueta `requiere-humano` y comenta los motivos él mismo. Ningún agente decide ni transcribe si algo se integra. Si hay conflictos, un agente mergea `desarrollo` en la rama dentro de la cola de integración y la PR **se vuelve a revisar**. Si CI falla, vuelve al implementador con la falla y se revisa de nuevo.
7. **Siguiente tanda** hasta que no queden tareas listas. Si la etapa terminó, abre la PR `desarrollo → master` con la etiqueta `requiere-humano` y la lista de lo sensible de prioridad alta de esa etapa que falta revisar.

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

## Lo que decide una persona

- La PR `desarrollo → master` de cada etapa, con una demo y lo sensible de prioridad alta revisado.
- Pasar a producción y ejecutar una migración de datos reales. Las credenciales y los secretos.
- Los archivos de control.
- Una PR con hallazgos graves que no se pudieron resolver.

Los ADR `Propuesta` los decide la sesión de revisión por delegación (2026-12-01) y quedan en la sección a del handoff para confirmar. Uno que cambie esta regla o los controles lo decide Lorenzo.

## Costo

Medirlo al cerrar la etapa 0, con `/usage` y el historial de `/workflows`, antes de proyectarlo al resto. Por tarea: 1 implementador, 1 evaluación, 2-3 revisores (más validadores y una segunda ronda si hay graves), 1 integrador. Palancas: `max` y `tandas` más bajos, specs más cortas, Sonnet para implementar (`model` en el workflow).
