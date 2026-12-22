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

- `evaluarPR()` separa `sensible` de `requiereHumano`. Son sensibles la tarea con `requiere_humano: true`, lo que toca identidad, auditoría, archivos, `modulos/stc`, `modulos/boletines`, `modulos/trafico` o el modo degradado de `apps/api` (estos cuatro, siempre con prioridad alta) y la decisión de un ADR `Propuesta` en una PR de plan.
- Una PR sensible se integra solo si su tarea trae la sección «Para la revisión final» con sus seis campos, con contenido y no un relleno («pendiente», «TODO», «.»); si falta algo, dice qué. Además la PR tiene que modificar su tarea, y `plan/revision-final.md` tiene que existir en `desarrollo` (o agregarlo la propia PR). La excepción es una tarea bloqueada: no construyó nada.
- Anotar no levanta nada de lo que frena: la etiqueta `requiere-humano`, los archivos de control, `docs/fuentes/`, salirse del módulo, cambiar el frontmatter (tampoco sacarse la marca) o cambiar un ADR ya decidido.
- Una PR de plan puede traer su propia tarea nueva y tocar `plan/decisiones.md`, `plan/handoff-cierre.md` y `plan/revision-final.md`. `plan/PLAN.md`, `docs/automatizacion.md` y los ADR 0002, 0006, 0007 y 0008 siguen siendo de una persona.
- Decidir un ADR cambia solo su línea «Estado:», queda registrado en `plan/decisiones.md` o en `plan/handoff-cierre.md` y lo hace una tarea que ya estaba en `desarrollo`. Un ADR que dice que reemplaza a otro lo decide una persona.
- La PR de plan no puede desarmar el control en dos pasos: su tarea nueva no lista requisitos ni toca `plan/requisitos/`, y piden una persona sacarle a otra tarea la marca de sensible o una dependencia, cambiarle el módulo o los requisitos, borrarla, agregar una de un módulo que el plan no conoce, o quitar, cambiar o dar por revisada una fila de `plan/revision-final.md`.
- Una PR cuya tarea ya figura `hecha` en `desarrollo` no se integra.
- La sección tiene que haber cambiado en esa PR: una nota vieja no habilita código nuevo. Tampoco vale dentro de un bloque de código o de un comentario.
- `pr.mjs --integrar` le pone la etiqueta `sensible` a lo que integra por esta vía. Una tarea bloqueada no la lleva: no se revisó ni se anotó.

## Notas

- **Tests cambiados, no aflojados.** Dos tests existentes afirmaban la regla vieja: «respeta requiere_humano…» y «identidad, auditoría y archivos siempre los aprueba una persona». Ahora comprueban que sin anotar no se integra, y que el motivo figura en `sensible`.
- **`CLAUDE.md` lo cambia Lorenzo:** el gancho del plugin no deja que un agente lo edite, aunque esté autorizado. En la regla que empieza con «**Nunca** pushear a `master`», el texto nuevo es:

  ```markdown
  - **Nunca** pushear a `master` ni integrar una PR con etiqueta `requiere-humano`: la lleva todo lo de la fila «Frena» de `docs/automatizacion.md` (archivos de control, credenciales, producción, migraciones destructivas, hallazgos graves sin resolver y lo demás que lista), y lo decide una persona.
  - **Lo sensible se integra revisado y anotado** (fila «Sensible» de esa tabla: STC, boletines de vía, tráfico, datos personales, migración de datos reales, efecto legal, identidad, auditoría, permisos de la base y lo demás que lista), solo con el «apta <sha>» de la sesión de revisión: la tarea lleva la sección «Para la revisión final». Una persona la revisa antes de `master`.
  ```

- **Lo que el script no puede ver** queda en manos de los revisores: datos reales, credenciales, un assert cambiado, y que lo anotado sea verdad.
- **Falta en `.claude/workflows/construir-etapa.js`** (no autorizado acá): el prompt de quien implementa no pide la sección, y el de los revisores no pide controlarla. Sin ella la PR no se integra, así que falla del lado seguro.
- **PR abiertas con la etiqueta `requiere-humano` de antes:** la etiqueta sigue frenando. La saca Lorenzo o la integra él.
- `.github/CODEOWNERS` todavía lista identidad, auditoría y archivos. Hoy no tiene efecto, porque el repo no tiene rulesets; si se activan, hay que sacarlos de ahí.
- **Cómo quedó cada punto de las dos revisiones de la #408** (Lorenzo autorizó el 2026-12-22 corregirlos en esta rama; cada uno tiene su test en `herramientas/lib.test.mjs`):
  1. **Registros.** En `plan/revision-final.md` solo se agregan filas a una tabla que ya está, con una celda por columna y «Revisado» vacío; el resto del archivo, también el texto, sigue igual y en el mismo orden. `plan/decisiones.md` y `plan/handoff-cierre.md` se editan en una PR de plan, sin borrar el archivo (decidido así).
  2. **Decidir un ADR.** Cambia solo la línea «Estado:» y queda en `plan/decisiones.md` o en `plan/handoff-cierre.md`; si no, frena.
  3. **Otras tareas.** Frena si cambia `modulo` o `requisitos`, si saca una dependencia, si saca `requiere_humano: true`, si cambia el `id` o si reabre una tarea `hecha`. El id de una tarea nueva es el de su archivo y no lo usa otra: si no, taparía a la original. `pr.mjs` bloquea si una tarea tiene más de un archivo. En `plan/tareas/` solo hay tareas (`<id>-<nombre>.md`, sin subcarpetas) y el `README.md`, que no se trata como tarea; cualquier otro archivo frena. El módulo de una tarea nueva tiene que ser un paquete del workspace, una carpeta de la tabla de `plan/PLAN.md` o un especial que ya se usa (`plan/tareas`, `plan/requisitos/<COD>.md`, `herramientas`, `infra`). Se controla en la PR de plan y no en `parsearTarea`, porque hay 13 tareas de `modulos/boletines`, que todavía no existe.
  4. **Fuentes.** `docs/fuentes/` frena siempre, igual que `plan/PLAN.md` y `docs/automatizacion.md`.
  5. **Marca que frene T2-54.** Ya no hace falta: la migración es sensible, y ejecutarla en producción es de Lorenzo.
  6. **Orden de integración.** La #407 (T1-373) antes que esta. Hasta entonces falta `plan/revision-final.md` y lo sensible no se integra (punto 13).
  7. **Tipo de archivo.** En los tres registros y en las tareas frena un cambio de tipo, un modo que no sea de archivo común o un estado desconocido. Un alta de `plan/revision-final.md` vale solo si no existía.
  8. **Tarea ya hecha.** Si figura `hecha` en `desarrollo`, la PR se bloquea.
  9. **Nota de esta PR.** Lo sensible modifica el archivo de su tarea, y la sección es distinta de la de `desarrollo` y de la del commit del que salió la rama. No cuentan espacios ni caracteres invisibles. No puede haber HTML crudo antes de la sección ni adentro, porque la podría ocultar: una etiqueta va entre backticks, bien cerrados en su línea. Tampoco un retorno de carro suelto, ni un bloque de código dentro del marcador de una lista o de una cita, con cuatro espacios o más, o que no cierre con la misma sangría: ahí no es seguro qué se ve.
  10. **Tarea de plan que nace en su PR.** No decide ADR ni toca `plan/requisitos/`; sí los registros y otras tareas, dentro del punto 3.
  11. **Contenido mínimo.** Cada campo lleva al menos dos palabras distintas y diez letras, sin contar relleno, direcciones, entidades HTML ni caracteres invisibles. Los once temas del registro valen tal como figuran, con su número. «Prioridad» es alta o media.
  12. **ADR fuera de la delegación.** Quedó una lista de excluidos: 0002, 0006, 0007, 0008 y todo el que diga que reemplaza, sustituye, deroga o deja sin efecto a otro, antes o después del cambio. Los demás ya decididos (0011 y 0012 incluidos) no se pueden volver a decidir.
  13. **Sin registro.** Lo sensible no se integra si `plan/revision-final.md` no existe en `desarrollo`, salvo que la propia PR lo agregue.
