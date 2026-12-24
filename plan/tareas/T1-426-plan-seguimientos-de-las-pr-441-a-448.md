---
id: T1-426
titulo: Plan: seguimientos de las PR 441 a 448
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #441 a #448: cuatro tareas nuevas, una decisión del dominio, lo que tiene que hacer quien opera el sistema y las filas de la revisión final.

## Criterio de aceptación

- Existen las tareas T1-427 a T1-430.
- `plan/decisiones.md` y la sección a del handoff tienen la decisión sobre la firma y la toma de posesión.
- La sección c del handoff suma tres instrucciones de operación. La sección d da por cumplida la condición de T1-411 y suma T1-422.
- `plan/revision-final.md` tiene las filas de la #443 a la #448.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md): Worker: un resto de exportación que no se puede borrar le llega a una persona.
  - [T1-428](T1-428-bienes-una-foto-con-menos-plazo-de-retencion-que-el-nuevo-no-se-da-por-perdida.md): Bienes: una foto con menos plazo de retención que el nuevo no se da por perdida.
  - [T1-429](T1-429-sucesos-el-cursor-del-tablero-no-corta-el-vencimiento-al-milisegundo.md): Sucesos: el cursor del tablero no corta el vencimiento al milisegundo.
  - [T1-430](T1-430-api-la-prueba-de-la-exportacion-arranca-el-worker-con-la-marca-de-produccion.md): API: la prueba de la exportación arranca el worker con la marca de producción.
- **T1-422 pasa a prioridad alta** y es condición de la primera toma de posesión. No cambian sus criterios.
- **T1-386 espera a T1-430:** un test de `apps/api` arranca el worker en modo producción sobre una base sin la marca. No cambian sus criterios.
- **T1-380 suma un criterio:** la carga avisa si no pudo dar el permiso para leer la marca.
- **T1-403 no se toca:** está en curso. Los dos puntos que sumó la sesión de revisión en la PR #446 van en las Notas de esa tarea, en su PR.
- **Una tarea pedida no se carga:** que la API valide la firma y las líneas de la concesión como el worker. La API no lee `CONCESION_FIRMA_DEL_CONTRATO` ni `CONCESION_LINEAS` (`apps/api/src/configuracionDeLosModulos.ts`): no tiene qué comparar.
- La #440, la #441 y la #442 llevan su fila en la revisión final cuando se integren.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** queda escrito que la firma del contrato y la toma de posesión no pueden ser el mismo día, y tres instrucciones para quien opera el sistema: revisar todos los días la cola de restos sin borrar, borrar el disco temporal de una máquina que se da de baja y no subir el plazo de retención con fotos pendientes. No cambia código. Se cargan cuatro tareas. T1-422 pasa a ser condición de la primera toma de posesión, T1-386 espera a T1-430 y T1-380 suma un criterio.
- **Por qué es sensible:** con fechas que no cumplen esa regla no sale ningún aviso de plazos. Las instrucciones cuidan datos personales en claro (Ley 25.326, art. 9) y evidencia de los bienes (contrato 6.3.5). La decisión la tomó la sesión de revisión, por delegación.
- **Qué mirar:** ¿quién va a cumplir las tres instrucciones de operación en producción, y dónde queda anotado que lo hizo?
- **Si está mal:** la regla de las fechas se cambia en `plan/decisiones.md` y en `modulos/trafico`. Las instrucciones se corrigen en el handoff.
