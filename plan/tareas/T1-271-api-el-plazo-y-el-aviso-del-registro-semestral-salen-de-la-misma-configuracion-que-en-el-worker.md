---
id: T1-271
titulo: API: el plazo y el aviso de la remisión del registro semestral salen de la misma configuración que en el worker
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-177, T1-274, T1-275]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Seguimiento de la sesión de revisión del 2026-12-10, por delegación de Lorenzo. T1-177 (`apps/worker`, lista) hace configurables en el worker el plazo y el aviso de la remisión del registro semestral (`concesion.registroSemestral`), pero la API no los expone: `ConcesionDeLaApi` (`apps/api/src/configuracionDeLosModulos.ts`, líneas 14 a 21) tiene solo `empresa`, `tomaDePosesion` y `finDeConcesion`, y `leerConfiguracionDeLosModulos` (líneas 71 a 129) no lee nada del registro. La API muestra el mismo reloj en la pantalla del registro (`remision.vence` y `remision.avisoDesde` en la respuesta del registro, `modulos/sucesos/src/aplicacion/parteYRegistro.ts`, líneas 384 a 390, por `opcionesDeRemision`, líneas 47 a 50): si se configura solo en el worker, el aviso y la pantalla muestran plazos distintos (T1-177, Notas, línea 31). Es un plazo con multa: 100 UP por día de demora (anexo IV 5.5; REQ-SUC-014).

## Criterio de aceptación

- `apps/api/src/configuracionDeLosModulos.ts` lee `CONCESION_REGISTRO_DIAS_PARA_REMITIR` y `CONCESION_REGISTRO_AVISO_DIAS_ANTES` con la función de T1-274 (`registroSemestralDesdeEntorno` o el nombre que fije esa tarea, importada de `@crm/sucesos/http`), la misma que usa el worker por T1-177: sin parseo ni validación propios en `apps/api`. Sus problemas se suman a `problemas` (la API no arranca con un valor inválido, como con las otras `CONCESION_*`), y el resultado va en `ConcesionDeLaApi` como `registroSemestral` opcional; ausentes las variables, no se pasa nada y rige el valor por omisión del módulo.
- `composicion.ts` ya pasa `configuracion.concesion` a los módulos (línea 86): el módulo de sucesos recibe `registroSemestral` sin otro cambio de composición. Si el tipo de `Puertos` lo exige, se ajusta solo en `apps/api`.
- Tests en `apps/api/src/configuracionDeLosModulos.test.ts` (REQ-SUC-014 en el título): sin variables, `registroSemestral` queda ausente; con valores válidos, llega a la concesión; con cada valor inválido, el `ErrorDeConfiguracion` nombra la variable; y con un mismo entorno, `concesion.registroSemestral` de la API es igual (`toEqual`) a lo que devuelve la función de T1-274, que es lo que recibe el worker por T1-177.
- **Mismo plazo en la API y en el worker:** un test de composición (en `apps/api/src/composicion.test.ts` o junto a la ruta) arma la API con `CONCESION_REGISTRO_DIAS_PARA_REMITIR` y `CONCESION_REGISTRO_AVISO_DIAS_ANTES` (p. ej. 15 y 5) y comprueba que la ruta del registro semestral devuelve en `remision.vence` y `remision.avisoDesde` el vencimiento y el aviso que calcula `opcionesDeRemision` con esa configuración, los mismos que usa la tarea `sucesos.remision-del-registro-semestral` del worker con el mismo entorno (comparando contra el resultado de la función de T1-274 pasado al reloj del módulo, sin importar `apps/worker`).
- Las variables no se documentan en `.env.example` ni en `infra/` (archivos de control): se anotan en Notas para la sección c del handoff (en la PR #268), junto con las de T1-177.
- Nada cambia fuera de `apps/api`; ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Sesión de revisión del 2026-12-10, por delegación de Lorenzo; `plan/handoff-cierre.md`, sección d, fila «Plazo del registro semestral en la API» (en la PR #268); T1-177, Notas (línea 31).
- Técnico 8.4.1; contrato 7.6.5.1; anexo IV 5.5; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-014, «Interpretación: validar con el asesor»).
- Verificado contra `origin/desarrollo` (`7c22fb7`): `apps/api/src/configuracionDeLosModulos.ts` (líneas 14 a 21 y 71 a 129), `apps/api/src/composicion.ts` (línea 86), `apps/worker/src/configuracionDeLosModulos.ts` (sin `registroSemestral`: T1-177 sigue `lista`), `modulos/sucesos/src/aplicacion/comun.ts` (línea 35) y `src/aplicacion/parteYRegistro.ts` (líneas 47 a 50 y 384 a 390).

## Notas

- Creada por T1-264 (2026-12-10).
- **Un módulo por tarea:** hoy el parseo no existe en ningún lado (T1-177 está `lista`). Para no duplicarlo entre `apps/api` y `apps/worker`, la lectura y la validación van a `modulos/sucesos` (T1-274, otro módulo, por eso se dividió) y T1-177 se ajustó para usarla (Ajuste de T1-264 en sus Notas). Mover un parseo ya escrito en `apps/worker` habría tocado dos apps en una tarea.
- **Humana:** cambia la configuración de arranque de la API (dos variables nuevas que, inválidas, impiden arrancar, también en producción) y fija un plazo con multa. Por la instrucción 9 de T0-30, ninguna tarea automática depende de ella; sus dependencias (T1-177 y T1-274) son automáticas, lo que la regla permite. (Reemplazado por la nota siguiente: ahora son humanas.)
- **Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10), por delegación de Lorenzo:** T1-142, T1-274 y T1-177 pasaron a humanas (T1-142 cambia `expect` existentes al contar el plazo en días hábiles), coherente con esta. La regla sigue cumplida: de esta no depende ninguna automática. La unidad del plazo (días hábiles o corridos) queda «a validar con el asesor» (`plan/handoff-cierre.md`, sección b, en la PR #268).
- **Ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10), por delegación de Lorenzo:** suma T1-275 a `depende` (el plazo del registro semestral en días hábiles, separado de T1-142 en una tarea humana propia; T1-274 y T1-177 dependen de ella). Sigue humana y la regla sigue cumplida: de esta no depende ninguna tarea.
