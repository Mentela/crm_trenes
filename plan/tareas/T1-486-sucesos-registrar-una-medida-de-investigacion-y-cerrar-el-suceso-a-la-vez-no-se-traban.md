---
id: T1-486
titulo: Sucesos: registrar una medida de investigación y cerrar el suceso a la vez no se traban
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-473]
requisitos: [REQ-SUC-013]
requiere_humano: true
---

## Objetivo

`registrarMedida` (`src/aplicacion/medidas.ts`), con origen «investigación», bloquea el informe y después toma el suceso por la clave foránea de la medida. El cierre los toma al revés. Los dos a la vez se pueden trabar, y uno responde 500.

## Criterio de aceptación

- `registrarMedida` toma primero el suceso, pasando «compartir» a `sucesoAutorizado`, igual que `informeParaEscribir`.
- Un test fuerza el orden y falla con `deadlock detected` sin el arreglo.
- `pnpm verificar` en verde.

## Fuentes

- REQ-SUC-013; ADR 0009.

## Notas

- Prioridad media. No corrompe datos: quien recibe el 500 puede reintentar.
- Pedida por la sesión de revisión en la PR #490, 2026-12-25. Vista leyendo el código, sin reproducir.

### Hecho

- `registrarMedida` pasa «compartir» a `sucesoAutorizado`: toma primero el suceso y después el informe, el orden de `BloqueoDelSuceso` y el de `informeParaEscribir`. Vale para todos los orígenes; los que no son «investigación» ya tomaban ese mismo candado por la clave foránea, más tarde.
- El test está en `src/http/expedienteConcurrencia.test.ts`. Otra conexión toma los candados en el orden de `cerrarSuceso` (el suceso `for update`, después el informe `for share`) con el registro de la medida, pedido por la API, esperando en el medio. Sin el arreglo falla con `error: deadlock detected`; con el arreglo la medida responde 201.
- **Reproducido, con un alcance menor al que decía la tarea:** solo se cruzan con un intento de cierre que no iba a pasar. Con el informe firmado, la medida se rechaza (409) antes de tomar el suceso; sin firmar, el cierre se rechaza (422), pero toma los candados antes de validar.

### El resto de `medidas.ts`, leído en el código

- `cumplirMedida` y `verificarMedida` bloquean la medida y hoy no toman el suceso: no cambian ninguna columna de clave foránea y no pisan textos.
- `avisarMedidasVencidas` bloquea la medida y después toma el suceso por la clave foránea de la alerta. Es el orden inverso, pero nadie que bloquee el suceso `for update` bloquea después una medida, así que no hay con quién trabarse. No se tocó. Si algún día el cierre bloquea las medidas, hay que darlo vuelta.

### Sin cumplir o sin probar

- El test imita los candados del cierre con SQL; no corre `cerrarSuceso` a la vez.
- `pnpm verificar` entero queda para el CI. Acá corrieron por separado, con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre nueve archivos de `modulos/sucesos/src/http` (146 tests), con los de medidas, investigación, cierre y expediente.
- **Revisión:** la sesión no tenía herramienta de subagentes. La hizo el mismo agente sobre el diff, así que no es independiente.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** si una persona carga una medida de la investigación mientras otra intenta cerrar el mismo suceso, la segunda espera a la primera. Antes las dos operaciones podían trabarse, y una respondía con un error interno. No cambió ningún assert de tests existentes.
- **Por qué es sensible:** las medidas correctivas llevan un vencimiento, y el cierre deja el suceso sin cambios posibles. Ningún tema de la lista es exacto; este es el más cercano, por el vencimiento de las medidas. Este cambio no toca plazos, comunicaciones ni lo que se exige para cerrar.
- **Qué mirar:** una medida de la investigación solo entra mientras el informe no está firmado, y el suceso solo se cierra con el informe firmado. Si las dos personas coinciden con el informe sin firmar, la medida queda registrada y el cierre se rechaza porque falta la firma. ¿Es el resultado esperado?
- **Si está mal:** se corrige en el código, sin migración. La medida registrada queda en el suceso: la base no permite cambiar lo pedido en ella.
