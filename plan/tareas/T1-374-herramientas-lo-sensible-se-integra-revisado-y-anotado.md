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
- Una PR sensible se integra solo si su tarea trae la sección «Para la revisión final» con sus seis campos; si falta algo, dice qué. La excepción es una tarea bloqueada: no construyó nada.
- Anotar no levanta nada de lo que frena: la etiqueta `requiere-humano`, los archivos de control, salirse del módulo, cambiar el frontmatter (tampoco sacarse la marca) o cambiar un ADR ya decidido.
- Una PR de plan puede traer su propia tarea nueva y tocar `plan/decisiones.md`, `plan/handoff-cierre.md` y `plan/revision-final.md`. `plan/PLAN.md`, `docs/automatizacion.md` y los ADR 0006 y 0007 siguen siendo de una persona.
- La PR de plan no puede desarmar el control en dos pasos: su tarea nueva no lista requisitos, y piden una persona sacarle la marca de sensible a otra tarea, borrarla, o quitar, cambiar o dar por revisada una fila de `plan/revision-final.md`.
- La sección tiene que haber cambiado en esa PR: una nota vieja no habilita código nuevo. Tampoco vale dentro de un bloque de código o de un comentario.
- `pr.mjs --integrar` le pone la etiqueta `sensible` a lo que integra por esta vía.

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
- **Revisión de la #408 (hallazgos graves sin corregir en esta rama):** los siete graves confirmados piden cambiar `herramientas/lib.mjs` y `herramientas/pr.mjs`, que son archivos de control, así que el agente de corrección no los tocó. Quedan para Lorenzo antes de integrar: (1) que una PR de plan solo pueda agregar líneas a `plan/revision-final.md`, `plan/decisiones.md` y `plan/handoff-cierre.md`, sin completar «Revisado»; (2) que decidir un ADR cambie solo la línea `Estado:`, con 0002, 0008 y los que reemplacen 0006/0007 fuera de la delegación y la fila en «Aceptadas por delegación»; (3) que una PR de plan no cambie `requiere_humano`, `modulo`, `requisitos` ni `depende` de otras tareas, y que `parsearTarea` valide `modulo` contra los paquetes del workspace más `plan/tareas`; (4) que `plan/PLAN.md`, `docs/automatizacion.md` y `docs/fuentes/` frenen siempre; (5) una marca de frontmatter que frene de verdad las tareas de datos reales (T2-54), y `CLAUDE.md` actualizado junto con esta PR; (6) integrar T1-373 antes o junto con esta.
- **Segunda revisión de la #408 (sigue sin corregir, por la misma razón: archivos de control):** los graves se confirmaron otra vez y suman, además de (1) a (6): (7) en los tres registros, rechazar también el cambio de tipo (`T`, symlink) y las altas, no solo el borrado; (8) rechazar en `pr.mjs` una PR cuya tarea ya figura `hecha` en `origin/desarrollo` (hoy se reabre `tarea/T1-251` sin anotar, y una tarea sensible ya hecha se integra con la anotación vieja); (9) para lo sensible, exigir que la PR modifique `tarea.archivo` y que la sección «Para la revisión final» cambie respecto de la base; (10) que una tarea de plan nueva (sin base en desarrollo) no pueda decidir ADR, tocar otras tareas, los registros ni `plan/requisitos/`; (11) un contenido mínimo por campo de la anotación (rechazar «.», «-», «TODO», «N/A» y U+200B); (12) una lista de ADR que se pueden decidir por delegación, no de excluidos (fuera 0002, 0006, 0007, 0008, 0011, 0012 y los que digan «Reemplaza»); (13) que lo sensible frene si `plan/revision-final.md` no existe en `origin/desarrollo`. Cada uno con su test en `herramientas/lib.test.mjs`.
