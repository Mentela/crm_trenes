---
id: T1-177
titulo: Worker: el plazo y el aviso de la remisión del registro semestral salen de la configuración
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-274, T1-275]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

El reloj de remisión del registro semestral (`crearTareaDeRemisionDelRegistro`, `modulos/sucesos/src/worker.ts`, registrado por T1-145) lee `concesion.registroSemestral` (`diasParaRemitir`, `avisoDiasAntes`; `Concesion` en `modulos/sucesos/src/aplicacion/comun.ts`), pero la configuración del worker no lo expone: `ConcesionDelWorker` (`apps/worker/src/configuracionDeLosModulos.ts`) tiene solo `empresa`, `tomaDePosesion`, `finDeConcesion` y `lineas`. El reloj corre siempre con los valores por omisión del módulo (`DIAS_PARA_REMITIR_POR_DEFECTO` y `AVISO_DE_REMISION_POR_DEFECTO_DIAS`), aunque el plazo es una interpretación que hay que poder ajustar sin tocar el código (REQ-SUC-014: «validar con el asesor»; `plan/decisiones.md`).

## Criterio de aceptación

- `configuracionDeLosModulos.ts` lee `CONCESION_REGISTRO_DIAS_PARA_REMITIR` y `CONCESION_REGISTRO_AVISO_DIAS_ANTES` con la función de T1-274 (importada de `@crm/sucesos/worker`; sin parseo ni validación propios en `apps/worker`, porque la API usa la misma por T1-271) y pasa el resultado como `concesion.registroSemestral`, con la forma que tenga después de T1-275 (que pasa el plazo por omisión a 15 días hábiles y lo deja configurable). Ausentes, no se pasa nada y rige el valor por omisión del módulo. El comentario del archivo nombra las dos variables.
- Valores inválidos (no enteros, cero o negativos, o un aviso mayor o igual que el plazo; los detecta la función de T1-274) se suman a los problemas de configuración y el worker no arranca, como las otras `CONCESION_*`.
- Tests en `configuracionDeLosModulos.test.ts`: sin variables, `registroSemestral` queda ausente; con valores válidos, llegan a la concesión; con cada valor inválido, el problema se nombra. Test de composición: la tarea `sucesos.remision-del-registro-semestral` recibe la concesión con `registroSemestral`. Ningún test existente se afloja.
- Las variables no se documentan en `.env.example` ni en `infra/` (archivos de control): queda en `plan/decisiones.md`, pendientes, junto con las otras `CONCESION_*`.

## Fuentes

- Revisión de la PR #189 (T1-145), tanda del 2026-12-01.
- Técnico 8.4.1; contrato 7.6.5.1 (remisión del registro cada semestre); contrato 8.10.1 y 8.10.2 y PETG 13.2.4 y 13.2.5 (analogía de los 15 días hábiles, T1-275); [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-014).

## Notas

- Creada por T1-174 (2026-12-01). Depende de T1-142 (automática) porque cambia el plazo por omisión y la unidad: la configuración se lee con la forma que deje esa tarea.
- La API tampoco expone `registroSemestral` (`apps/api/src/configuracionDeLosModulos.ts`) y muestra el mismo reloj en el registro semestral (`modulos/sucesos/src/aplicacion/parteYRegistro.ts`): si se configura solo en el worker, el aviso y la pantalla pueden diferir. Exponerlo en la API es otra tarea (`apps/api`), con las mismas variables.
- **Ajuste de T1-264 (2026-12-10, sesión de revisión por delegación de Lorenzo):** la API lee las mismas variables en T1-271 (`apps/api`, humana), que reemplaza la frase «Exponerlo en la API es otra tarea» de la nota anterior. Para que la API y el worker no calculen plazos distintos, la lectura y la validación de las dos variables pasan a `modulos/sucesos` (T1-274, automática) y esta tarea la usa en lugar de escribir la suya: suma T1-274 a `depende` y cambian las dos primeras viñetas del criterio (los nombres de las variables quedan fijos). Ninguna automática depende de una humana: T1-271 depende de esta, no al revés. (Lo de «automática» lo reemplaza la nota siguiente.)
- **Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10), por delegación de Lorenzo:** pasa a `requiere_humano: true`, como T1-271. Depende de T1-142 y T1-274, que pasaron a humanas (T1-142 cambia `expect` existentes de `modulos/sucesos/src/http/parteYRegistro.test.ts` al contar el plazo en días hábiles), y por el ADR 0012 (consecuencias) y la instrucción 9 de T0-30 la que depende de una humana es humana. De esta depende solo T1-271 (humana). La unidad del plazo queda «a validar con el asesor» (`plan/handoff-cierre.md`, sección b, en la PR #268).
- **Ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10), por delegación de Lorenzo:** depende de T1-275 (el plazo del registro semestral en días hábiles, separado de T1-142 en una tarea humana propia) en lugar de T1-142; las menciones de T1-142 en el criterio y en Fuentes pasan a T1-275. Sigue `requiere_humano: true`: depende de T1-274 y T1-275, humanas. De esta depende solo T1-271 (humana).
