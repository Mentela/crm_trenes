---
id: T1-374
titulo: Herramientas: lo sensible se integra revisado y anotado, y solo frena lo que decide una persona
etapa: 1
modulo: herramientas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Aplicar en los controles la regla de T1-373 (`docs/automatizacion.md`, «Qué se integra, qué se anota y qué frena») con el diseño acordado con la sesión de revisión el 2026-12-22: ninguna PR se integra sin su «apta <sha>» sobre el commit exacto. Por eso `pr.mjs` no intenta adivinar qué PR puede ir sin revisión: frena lo inequívoco, pide que lo sensible quede anotado y le pasa avisos a quien revisa.

Lorenzo autorizó el 2026-12-22 editar `herramientas/pr.mjs` y `herramientas/lib.mjs` (con sus tests) solo para esto, en una PR aparte que integra él.

## Criterio de aceptación

- **Apta.** `pr.mjs --integrar` exige `--revisado <sha de 40>`, igual a la cabeza de la PR releída justo antes de integrar, y el merge queda atado a ese commit. No hay alternativa: `--sin-revision` da un error.
- **Frena** (etiqueta `requiere-humano`, espera a Lorenzo) lo de la lista «Qué frena» de las Notas. Anotar no lo levanta.
- **Sensible** significa solo que la tarea lleva la sección «Para la revisión final», para que una persona la lea antes de `master`. Sin la sección, o con otro formato, no se integra.
- **Avisos.** `evaluarPR()` devuelve `avisos` y `pr.mjs` los imprime en su JSON. Nunca bloquean ni piden la nota.
- Justo antes de integrar se vuelve a leer todo: estado, borrador, `mergeable`, etiquetas, rama destino, cabeza, `desarrollo` y la tarea. Si algo cambió desde la evaluación, no integra.
- `pr.mjs` no corre si `herramientas/` no es la del `desarrollo` recién traído de GitHub (no la de la referencia local), si tiene algo de más (también ignorado por git, o un `node_modules`) o si git tiene archivos suyos marcados `assume-unchanged` o `skip-worktree`. Lo comprueba antes de cargar ningún paquete.

## Notas

- **Qué frena:**
  - los archivos de control (también `playwright.config.*` y cambiar o sacar los scripts `e2e`, `test` y `typecheck` de un paquete), `docs/fuentes/`, `plan/PLAN.md` y `docs/automatizacion.md`;
  - los archivos de datos, por su extensión, salvo en `apps/datos-de-prueba/` y en `fixtures/` de un módulo (ahí son sensibles); un nombre con caracteres que no se ven; un enlace simbólico agregado o cambiado, en cualquier ruta; y una línea agregada que le asigne `production` a `NODE_ENV`, de cualquier forma, en algo que se ejecuta (no en un comentario ni en un `ENV` de Dockerfile; si ese `ENV` sigue en otro renglón, la continuación frena, porque se mira línea por línea);
  - borrar un archivo de test; y en uno, un `skip`, `only`, `todo`, `fixme`, `xit`… agregado, menos asserts que antes o asserts de valor cambiados por otros de presencia. Son las expresiones y las cuentas de `scripts/assert-skip-check.sh`, copiadas: un test lee el script y falla si dejan de ser las mismas. Además frenan `it.skip.each(…)`, `ctx.skip()` y `skip()`, y un assert comentado no cuenta;
  - los ADR 0002, 0006, 0007 y 0008, y el que diga que reemplaza a otro, también si es nuevo; decidir uno que habla de los controles (mientras sigue en Propuesta es un aviso); un ADR nuevo sin una sola línea «Estado:» en Propuesta, o que diga «Aceptada», «Rechazado»… en cualquier lado; decidir un ADR cambiando algo más que esa línea, sin registrarlo en `plan/decisiones.md` o `plan/handoff-cierre.md`, o con una tarea que nace en la misma PR; y cambiar uno ya decidido;
  - en los registros del plan: tocarlos desde otro módulo, borrarlos, un nombre que se confunde con el de uno, y en `plan/revision-final.md` cualquier cosa que no sea agregar filas con «Revisado» vacío;
  - en otra tarea: borrarla, reabrirla, darla por hecha, cambiarle el id, el módulo, los requisitos o su nota, y sacarle una dependencia o la marca `requiere_humano`;
  - una tarea nueva ya hecha, con un id repetido o de un módulo que no es un paquete, no está en la tabla de `plan/PLAN.md` ni lo usa una tarea de `desarrollo`;
  - la etiqueta `requiere-humano`, con cualquier mayúscula, y todo lo que ya frenaba: salirse del módulo, cambiar el frontmatter de la tarea, requisitos ajenos, dependencias raras, borrar líneas de `docs/arquitectura.md`.
- **Qué es sensible:** la tarea con `requiere_humano: true`; identidad, auditoría, archivos, STC, boletines, tráfico, y el modo degradado y el arranque de `apps/api`; datos en `fixtures/`; `docs/adr/`; `plan/decisiones.md` y `plan/handoff-cierre.md`; y una PR de plan que toca otra tarea. STC, boletines, tráfico y modo degradado van siempre con prioridad alta.
- **La nota:** los seis campos en su orden, sin HTML ni texto suelto, con un tema numerado de `plan/revision-final.md`. Es de esta PR: no estaba en `desarrollo` ni en el commit del que salió la rama. Si la PR cambia otra tarea, dice cuál: su id si cambió la etapa, el título o el cuerpo fuera de «Notas» (también si le agrega una sección «Para la revisión final»), y su transición si cambió el estado («T1-358: bloqueada → lista»). `plan/revision-final.md` tiene que existir en `desarrollo` o agregarlo la propia PR: la #407 (T1-373) se integra antes que esta.
- **Tarea bloqueada:** si la PR trae solo la tarea, con un ADR nuevo en Propuesta o sin ninguno, no se le exige la nota. Con dos ADR sí. Con cualquier otro archivo, además, frena.
- **Qué avisa:** tests o ayudantes de test que ya estaban, asserts negados agregados, archivos que crecen más de 30 KB, líneas o rutas de código que nombran el STC, los boletines o el modo degradado, un ADR que habla de los controles, y archivos nuevos de tipo desconocido.
- **Lo que el script no puede ver** queda en manos de los revisores y del «apta»:
  - quién dio el «apta»: solo comprueba que el sha sea el de la cabeza. El control es el canal: el «apta» vale solo si llega de la sesión de revisión, por mensaje y sobre ese commit. Quien integra no lo escribe por su cuenta;
  - si un test cambiado sigue probando lo mismo: un assert más débil, dentro de un `if` que nunca se cumple o sobre un doble; un salteo escrito de otra forma (`it["skip"]`, una opción que no va primera);
  - datos reales en un archivo de código, un `.json`, un `.sql`, un `.md` o una imagen;
  - credenciales, un host de producción, los permisos de la base y lo destructivo en los `.sql`;
  - un ADR que cambia los controles o reemplaza a otro dicho con otras palabras;
  - lo que cambie entre la última lectura y el merge, por ejemplo la etiqueta o `desarrollo` (el merge solo está atado al commit de la PR): se cierra con protección de ramas en GitHub;
  - un nombre con punto final (`cargar.sh.`), que Windows abre como si no lo tuviera;
  - y que lo anotado sea verdad.
- **Qué ocupa `lib.mjs`:** 1411 líneas; `desarrollo` tenía 763 y la meta era quedar por debajo de 1363. La pasan estos últimos controles, pedidos en la revisión. Lo que más se podría recortar es la lectura de Markdown de la nota (unas 60 líneas): queda porque la nota conserva su formato fijo.
- **Un ADR que «reemplaza»** se detecta con una lista corta de palabras cerca de «ADR» o de un número `0NNN`. Falla del lado seguro: de los 21 ADR actuales frenarían 3 que no reemplazan a otro (0016, 0020 y 0021, ya decididos). Ese caso lo decide Lorenzo.
- **Medido sobre las últimas 100 PR integradas** (cada commit contra su padre): 29 comunes, 53 sensibles, 11 frenadas y 7 que se bloquean porque su tarea no estaba en `desarrollo` ni es una de plan válida. Todas las sensibles lo son también por la marca de su tarea. Ninguna de las 100 frena por aflojar un test, por `NODE_ENV`, por un ADR nuevo (no hay) ni por un enlace simbólico.
- **`CLAUDE.md` lo cambia Lorenzo:** el gancho del plugin no deja que un agente lo edite. Son dos líneas de «Reglas de la casa». La que empieza con «**Nunca** pushear a `master`» pasa a:

  ```markdown
  - **Nunca** pushear a `master` ni integrar una PR sin el «apta <sha>» de la sesión de revisión sobre su commit exacto: lo necesitan todas. Lo que frena (etiqueta `requiere-humano`, fila «Frena» de `docs/automatizacion.md`) espera a Lorenzo. Lo sensible (fila «Sensible») lleva además en su tarea la sección «Para la revisión final», que una persona lee antes de `master`.
  ```

  La que empieza con «**Decisiones de arquitectura:**» pasa a:

  ```markdown
  - **Decisiones de arquitectura:** no se toman solas. Se escribe un ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`. Los ADR en `Propuesta` los decide la sesión de revisión por delegación, salvo los que cambian los controles, los ADR 0002, 0006, 0007 y 0008 y los que reemplazan a otro: esos los decide Lorenzo.
  ```

- **Falta en `.claude/workflows/construir-etapa.js`** (no autorizado acá). No correrlo hasta cambiarlo:
  - pasa como `--revisado` el commit que evaluó él, después de sus propios revisores, y no el del «apta» de la sesión de revisión: integraría sin ese «apta» y el script no lo puede notar;
  - manda las tareas bloqueadas con `--sin-revision`, que ahora da un error: quedan sin integrar;
  - no le pide la sección a quien implementa ni les pasa los `avisos` a los revisores.
- **PR abiertas con la etiqueta `requiere-humano` de antes:** la etiqueta sigue frenando. La saca Lorenzo o la integra él.
- `.github/CODEOWNERS` todavía lista identidad, auditoría y archivos. Hoy no tiene efecto, porque el repo no tiene rulesets; si se activan, hay que sacarlos de ahí.
