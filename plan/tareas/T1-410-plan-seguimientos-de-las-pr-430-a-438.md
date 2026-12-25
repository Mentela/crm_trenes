---
id: T1-410
titulo: Plan: seguimientos de las PR 430 a 438
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que dejó la revisión de las PR #430 a #438: siete tareas nuevas, una decisión del dominio, las filas de la revisión final y lo que hay que tener en cuenta al desplegar.

## Criterio de aceptación

- Existen las tareas T1-411 a T1-417.
- `plan/decisiones.md` y la sección a del handoff tienen qué significa corregir un nombre de la red.
- `plan/revision-final.md` tiene una fila por cada una de las PR #430, #433, #434, #435, #437 y #438.
- El handoff tiene lo que pide el despliegue (sección c), lo que falta antes de producción (sección d) y la deuda técnica (sección e).
- `plan/tareas/README.md` dice qué significa `requiere_humano: true` con la regla vigente y trae la nota en la plantilla.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-411](T1-411-worker-prioridad-alta-los-restos-de-la-exportacion-se-borran-tambien-sin-reiniciar.md): Worker: prioridad alta: los restos de la exportación se borran también sin reiniciar.
  - [T1-412](T1-412-stc-quitar-la-lista-de-tareas-que-el-worker-ya-no-usa.md): STC: quitar la lista de tareas que el worker ya no usa.
  - [T1-413](T1-413-trafico-quitar-la-lista-de-tareas-que-el-worker-ya-no-usa.md): Tráfico: quitar la lista de tareas que el worker ya no usa.
  - [T1-414](T1-414-worker-los-datos-de-la-concesion-mal-cargados-se-informan-al-leer-la-configuracion.md): Worker: los datos de la concesión mal cargados se informan al leer la configuración.
  - [T1-415](T1-415-sucesos-el-test-del-refresco-del-tablero-no-depende-de-la-carga-de-la-maquina.md): Sucesos: el test del refresco del tablero no depende de la carga de la máquina.
  - [T1-416](T1-416-bienes-la-base-exige-un-pedido-abierto-para-que-la-aplicacion-de-por-perdida-una-foto.md): Bienes: la base exige un pedido abierto para que la aplicación dé por perdida una foto.
  - [T1-417](T1-417-bienes-el-pedido-de-cierre-de-fotos-le-llega-a-quien-lo-confirma-y-se-puede-retirar.md): Bienes: el pedido de cierre de fotos le llega a quien lo confirma y se puede retirar.
- **Notas al día** en T1-221, T1-360, T1-389, T1-396, T1-398, T1-401 y T1-408: dicen cuándo se hizo la revisión independiente y qué tarea lleva cada seguimiento. No cambia ningún criterio de aceptación.
- T1-379 y T1-400 están en curso con criterios que sumó la sesión de revisión. Los escriben sus propias PR, para no tocar el mismo archivo desde dos ramas.
- Sin fila en la revisión final: #431 y #432, que integró Lorenzo, y #436, que no es sensible.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base
- **Prioridad:** media
- **Qué cambió:** queda escrito qué significa corregir el nombre de una línea, un ramal o una estación: arregla un error de tipeo, el anterior queda solo en la auditoría y no cambia lo ya firmado. No cambia código. Se cargan siete tareas; una, T1-411, es condición del primer despliegue. En T1-221, T1-360, T1-389, T1-396, T1-398, T1-401 y T1-408 cambian solo las Notas.
- **Por qué es sensible:** el nombre es lo que se lee en el inventario de la concesión (contrato 5.4.2). La decisión la tomó la sesión de revisión, por delegación.
- **Qué mirar:** ¿está bien que un cambio de nombre real, con acto y fecha, no se cargue con esta corrección?
- **Si está mal:** se corrige la regla en `plan/decisiones.md`; los nombres anteriores se recuperan de la auditoría.
