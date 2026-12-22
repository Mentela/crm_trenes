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

Aplicar en los controles la regla de T1-373 (`docs/automatizacion.md`, «Qué se integra, qué se anota y qué frena»). Lorenzo autorizó el 2026-12-22 editar `herramientas/pr.mjs`, `herramientas/lib.mjs` (con sus tests) y `CLAUDE.md` solo para esto, en una PR aparte que integra él.

## Criterio de aceptación

- `evaluarPR()` separa `sensible` de `requiereHumano`. Son sensibles la tarea con `requiere_humano: true`; lo que toca identidad, auditoría o archivos, `modulos/stc`, `modulos/boletines`, `modulos/trafico` o el modo degradado de `apps/api` (estos cuatro, siempre con prioridad alta); `plan/decisiones.md` y `plan/handoff-cierre.md`; los datos en `fixtures/` de un módulo; un assert existente cambiado; y la decisión de un ADR `Propuesta` en una PR de plan.
- Una PR sensible se integra solo si modifica su tarea y esta trae la sección «Para la revisión final», cambiada en esa PR y con el formato fijo (punto A). `plan/revision-final.md` tiene que existir en `desarrollo` o agregarlo la propia PR. La excepción es una tarea bloqueada: no construyó nada.
- Anotar no levanta nada de lo que frena: la etiqueta `requiere-humano`, los archivos de control, `docs/fuentes/`, salirse del módulo, cambiar el frontmatter (tampoco sacarse la marca), cambiar un ADR ya decidido, datos reales o un test aflojado.
- Una PR de plan puede traer su propia tarea nueva y tocar `plan/decisiones.md`, `plan/handoff-cierre.md` y `plan/revision-final.md`. `plan/PLAN.md`, `docs/automatizacion.md` y los ADR 0002, 0006, 0007 y 0008 siguen siendo de una persona.
- Decidir un ADR cambia solo su línea «Estado:», queda registrado en `plan/decisiones.md` o en `plan/handoff-cierre.md` y lo hace una tarea que ya estaba en `desarrollo`. Lo decide una persona si reemplaza a otro ADR o si habla de los controles; uno nuevo que hable de los controles también frena.
- La PR de plan no puede desarmar el control en dos pasos: su tarea nueva no lista requisitos ni toca `plan/requisitos/`, y piden una persona sacarle a otra tarea la marca de sensible o una dependencia, cambiarle el módulo, los requisitos o su nota para la revisión final, borrarla, agregar una de un módulo que el plan no conoce o de control, o quitar, cambiar o dar por revisada una fila de `plan/revision-final.md`.
- Una PR cuya tarea ya figura `hecha` en `desarrollo` no se integra.
- Justo antes de integrar, `pr.mjs` vuelve a leer la PR.
- `pr.mjs --integrar` le pone la etiqueta `sensible` a lo que integra por esta vía. Una tarea bloqueada no la lleva: no se revisó ni se anotó.

## Notas

- **Tests cambiados, no aflojados.** Dos tests existentes afirmaban la regla vieja: «respeta requiere_humano…» y «identidad, auditoría y archivos siempre los aprueba una persona». Ahora comprueban que sin anotar no se integra, y que el motivo figura en `sensible`.
- **`CLAUDE.md` lo cambia Lorenzo:** el gancho del plugin no deja que un agente lo edite, aunque esté autorizado. Son dos líneas de «Reglas de la casa». La que empieza con «**Nunca** pushear a `master`» pasa a:

  ```markdown
  - **Nunca** pushear a `master` ni integrar una PR con etiqueta `requiere-humano`: la lleva todo lo de la fila «Frena» de `docs/automatizacion.md` (archivos de control, credenciales, producción, migraciones destructivas, hallazgos graves sin resolver y lo demás que lista), y lo decide una persona.
  - **Lo sensible se integra revisado y anotado** (fila «Sensible» de esa tabla: STC, boletines de vía, tráfico, datos personales, migración de datos reales, efecto legal, identidad, auditoría, permisos de la base y lo demás que lista), solo con el «apta <sha>» de la sesión de revisión: la tarea lleva la sección «Para la revisión final». Una persona la revisa antes de `master`.
  ```

  La que empieza con «**Decisiones de arquitectura:**» pasa a:

  ```markdown
  - **Decisiones de arquitectura:** no se toman solas. Se escribe un ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`. Los decide la sesión de revisión por delegación, salvo los que cambian los controles, los ADR 0002, 0006, 0007 y 0008 y los que reemplazan a otro: esos los decide Lorenzo.
  ```

- **Lo que el script no puede ver** queda en manos de los revisores: credenciales; datos reales escritos en el código, en un `.md`, en una imagen o repartidos en archivos chicos; un host de producción (no hay una lista de hosts); los permisos de la base y lo destructivo en los `.sql`; un test aflojado sin tocar el assert (los casos de un `it.each`, un doble que devuelve lo que se espera, un `tsconfig.json` que excluye archivos, un assert metido en un bloque `if (…) { … }`; en una sola línea o detrás de un `return;` sí lo ve, como sensible); y que lo anotado sea verdad.
- **Falta en `.claude/workflows/construir-etapa.js`** (no autorizado acá): el prompt de quien implementa no pide la sección, y el de los revisores no pide controlarla. Sin ella la PR no se integra, así que falla del lado seguro.
- **PR abiertas con la etiqueta `requiere-humano` de antes:** la etiqueta sigue frenando. La saca Lorenzo o la integra él.
- `.github/CODEOWNERS` todavía lista identidad, auditoría y archivos. Hoy no tiene efecto, porque el repo no tiene rulesets; si se activan, hay que sacarlos de ahí.
- **Cómo quedó cada punto de las dos revisiones de la #408** (Lorenzo autorizó el 2026-12-22 corregirlos en esta rama; cada uno tiene su test en `herramientas/lib.test.mjs`):
  1. **Registros.** En `plan/revision-final.md` solo se agregan filas a una tabla que ya está, con una celda por columna y «Revisado» vacío; el resto del archivo, también el texto, sigue igual y en el mismo orden. `plan/decisiones.md` y `plan/handoff-cierre.md` se editan en una PR de plan, sin borrar el archivo (decidido así).
  2. **Decidir un ADR.** Cambia solo la línea «Estado:» y queda en `plan/decisiones.md` o en `plan/handoff-cierre.md`; si no, frena.
  3. **Otras tareas.** Frena si cambia `modulo` o `requisitos`, si saca una dependencia, si saca `requiere_humano: true`, si cambia el `id` o si reabre una tarea `hecha`. El id de una tarea nueva es el de su archivo y no lo usa otra: si no, taparía a la original. `pr.mjs` bloquea si una tarea tiene más de un archivo. En `plan/tareas/` solo hay tareas (`<id>-<nombre>.md`, sin subcarpetas) y el `README.md`, que no se trata como tarea; cualquier otro archivo frena. El módulo de una tarea nueva tiene que ser un paquete del workspace, una carpeta de la tabla de `plan/PLAN.md` o un paquete nuevo de `apps/` (punto D). Se controla en la PR de plan y no en `parsearTarea`, porque hay 13 tareas de `modulos/boletines`, que todavía no existe.
  4. **Fuentes.** `docs/fuentes/` frena siempre, igual que `plan/PLAN.md` y `docs/automatizacion.md`.
  5. **Marca que frene T2-54.** Ya no hace falta: la migración es sensible, y ejecutarla en producción es de Lorenzo.
  6. **Orden de integración.** La #407 (T1-373) antes que esta. Hasta entonces falta `plan/revision-final.md` y lo sensible no se integra (punto 13).
  7. **Tipo de archivo.** En los tres registros y en las tareas frena un cambio de tipo, un modo que no sea de archivo común o un estado desconocido. Un alta de `plan/revision-final.md` vale solo si no existía.
  8. **Tarea ya hecha.** Si figura `hecha` en `desarrollo`, la PR se bloquea.
  9. **Nota de esta PR.** Lo sensible modifica el archivo de su tarea, y la sección es distinta de la de `desarrollo` y de la del commit del que salió la rama. No cuentan espacios ni caracteres invisibles. El resto lo reemplaza el formato fijo (punto A).
  10. **Tarea de plan que nace en su PR.** No decide ADR ni toca `plan/requisitos/`; sí los registros y otras tareas, dentro del punto 3.
  11. **Contenido mínimo.** Cada campo lleva al menos dos palabras distintas y diez letras, sin contar relleno, direcciones, entidades HTML ni caracteres invisibles. «Tema» empieza con el número y el nombre de un tema de `plan/revision-final.md`. «Prioridad» es alta o media.
  12. **ADR fuera de la delegación.** Quedó una lista de excluidos: 0002, 0006, 0007, 0008 y todo el que diga que reemplaza, sustituye, deroga o deja sin efecto a otro ADR, nombrándolo o por su número, antes o después del cambio. Los demás ya decididos (0011 y 0012 incluidos) no se pueden volver a decidir.
  13. **Sin registro.** Lo sensible no se integra si `plan/revision-final.md` no existe en `desarrollo`, salvo que la propia PR lo agregue.
- **Quinta ronda (2026-12-22).** Reglas cortas que fallan del lado seguro, pensadas para un agente que se equivoca o toma un atajo. Cada punto tiene su test:
  - **A. Formato fijo de la nota.** El título, una sola vez en el archivo; los seis campos en orden y una vez cada uno; líneas en blanco y continuaciones con dos espacios. Sin cercas de código, HTML fuera de backticks, definiciones de enlace, notas al pie ni caracteres invisibles. Otro campo no se admite. Antes de la sección, las cercas cierran y no hay comentarios abiertos ni HTML que la pueda tapar (`<details>`, `<div>`…); un marcador como `<hora>` no molesta.
  - **B.** `plan/decisiones.md` y `plan/handoff-cierre.md` son sensibles por la ruta. Desde un módulo que no es el de plan siguen frenando.
  - **C. ADR que hablan de los controles:** frenan nuevos o al decidirlos; también si nombran `CLAUDE.md` o dicen quién revisa, integra o aprueba PR, en cualquier orden. Una PR puntual («PR #249», «esta PR») no cuenta. «Los reemplazos de rieles» ya no frena.
  - **D. Módulo de una tarea nueva:** un paquete del workspace, uno de la tabla del plan, o `apps/<nombre>` si una tarea dice «Paquete nuevo … `apps/<nombre>`» en una misma línea. Nada de `docs`, `plan`, `plan/requisitos/*`, `herramientas`, `infra` ni archivos de control: esas tareas las crea una persona.
  - **E.** La nota de otra tarea no se cambia ni se borra. Una PR de plan tampoco da por hecha una tarea que no es la suya.
  - **F. Datos:** frenan por extensión; un `.json` con 50 objetos o listas agregados, o 100 comas, y un `.sql` con `COPY … FROM` o 50 filas de `INSERT` o más. En `apps/datos-de-prueba/` es común y en `fixtures/` de un módulo es sensible. `NODE_ENV=production` delante de un comando frena en `package.json`, scripts, YAML y Dockerfile.
  - **G.** Antes de integrar se vuelven a mirar etiqueta, cabeza, base y estado (`motivoParaNoIntegrar`).
  - **H. Tests** (`*.test.*` y `*.spec.*`, como el pre-commit): frenan un skip (también `ctx.skip()` y la opción `skip`), only, todo, fixme, fail o test comentado agregado, menos asserts en un archivo (los comparadores como `expect.any()` no cuentan), un assert de valor cambiado por uno de presencia sobre lo mismo, y borrar o renombrar un test. Un assert cambiado es sensible y la nota tiene que nombrar el archivo.
  - **I. Registros:** frenan los enlaces simbólicos y los nombres que se confunden con un registro.
  - **J.** Una fila nueva de `plan/revision-final.md` puede llevar `<algo>` entre backticks.
- **Sexta ronda (2026-12-22).** Con test cada punto:
  - Una tarea nueva de una PR de plan nace `pendiente`, `lista` o `bloqueada`: `hecha` habilitaría a las que dependen de ella sin construirla.
  - `playwright.config.*` es de control, y frena cambiar o sacar los scripts `e2e`, `test` y `typecheck` que un paquete ya tenía.
  - Un ADR habla de los controles también si nombra CI, el orquestador, los revisores o el «apta», o si dice que la sesión principal o la de revisión integra o aprueba, o que algo se integra a `desarrollo`. Por eso frena un ADR que solo suma un servicio a CI: también cambia un archivo de control.
  - Un ADR reemplaza a otro solo si lo afirma: «no se modifica» no cuenta, ni el número de una migración.
  - Datos: se suman `.txt`, `.xml`, `.tab`, `.pdf`, `.doc(x)`, `.mdb`, `.accdb` y los demás comprimidos. Una licencia o un `robots.txt` nuevos también frenan.
  - Tests: `todo: true` frena también en su propia línea; los asserts se comparan enteros aunque tengan un callback adentro; y las mismas reglas valen para los ayudantes `*.test-utils.*`, también al borrarlos.
