---
id: T1-177
titulo: Worker: el plazo y el aviso de la remisión del registro semestral salen de la configuración
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-142]
requisitos: [REQ-SUC-014]
requiere_humano: false
---

## Objetivo

El reloj de remisión del registro semestral (`crearTareaDeRemisionDelRegistro`, `modulos/sucesos/src/worker.ts`, registrado por T1-145) lee `concesion.registroSemestral` (`diasParaRemitir`, `avisoDiasAntes`; `Concesion` en `modulos/sucesos/src/aplicacion/comun.ts`), pero la configuración del worker no lo expone: `ConcesionDelWorker` (`apps/worker/src/configuracionDeLosModulos.ts`) tiene solo `empresa`, `tomaDePosesion`, `finDeConcesion` y `lineas`. El reloj corre siempre con los valores por omisión del módulo (`DIAS_PARA_REMITIR_POR_DEFECTO` y `AVISO_DE_REMISION_POR_DEFECTO_DIAS`), aunque el plazo es una interpretación que hay que poder ajustar sin tocar el código (REQ-SUC-014: «validar con el asesor»; `plan/decisiones.md`).

## Criterio de aceptación

- `configuracionDeLosModulos.ts` lee dos variables opcionales (por ejemplo `CONCESION_REGISTRO_DIAS_PARA_REMITIR` y `CONCESION_REGISTRO_AVISO_DIAS_ANTES`; el nombre exacto lo fija la tarea y lo documenta en el comentario del archivo) y las pasa como `concesion.registroSemestral`, con la forma que tenga después de T1-142 (que pasa el plazo por omisión a 15 días hábiles y lo deja configurable). Ausentes, no se pasa nada y rige el valor por omisión del módulo.
- Valores inválidos (no enteros, cero o negativos, o un aviso mayor o igual que el plazo) se suman a los problemas de configuración y el worker no arranca, como las otras `CONCESION_*`.
- Tests en `configuracionDeLosModulos.test.ts`: sin variables, `registroSemestral` queda ausente; con valores válidos, llegan a la concesión; con cada valor inválido, el problema se nombra. Test de composición: la tarea `sucesos.remision-del-registro-semestral` recibe la concesión con `registroSemestral`. Ningún test existente se afloja.
- Las variables no se documentan en `.env.example` ni en `infra/` (archivos de control): queda en `plan/decisiones.md`, pendientes, junto con las otras `CONCESION_*`.

## Fuentes

- Revisión de la PR #189 (T1-145), tanda del 2026-12-01.
- Técnico 8.4.1; contrato 7.6.5.1 (remisión del registro cada semestre); contrato 8.10.1 y 8.10.2 y PETG 13.2.4 y 13.2.5 (analogía de los 15 días hábiles, T1-142); [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-014).

## Notas

- Creada por T1-174 (2026-12-01). Depende de T1-142 (automática) porque cambia el plazo por omisión y la unidad: la configuración se lee con la forma que deje esa tarea.
- La API tampoco expone `registroSemestral` (`apps/api/src/configuracionDeLosModulos.ts`) y muestra el mismo reloj en el registro semestral (`modulos/sucesos/src/aplicacion/parteYRegistro.ts`): si se configura solo en el worker, el aviso y la pantalla pueden diferir. Exponerlo en la API es otra tarea (`apps/api`), con las mismas variables.
