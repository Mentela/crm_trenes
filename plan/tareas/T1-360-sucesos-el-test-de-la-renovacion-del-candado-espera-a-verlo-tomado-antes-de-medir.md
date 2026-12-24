---
id: T1-360
titulo: Sucesos: el test de la renovación del candado de la verificación espera a ver el candado tomado antes de medir el vencimiento
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-129]
requisitos: [REQ-SUC-010]
requiere_humano: false
---

## Objetivo

El test «REQ-SUC-010: la verificación renueva el candado mientras lee: una lectura más larga que el vencimiento no lo pierde» (`modulos/sucesos/src/http/evidenciasYMedidasAcotadas.test.ts:642`) es intermitente bajo carga y frena el CI de PR que no tocan sucesos. Pasó en la #390, que solo cambia archivos `.md` del plan (run 50330885991, job 155257908581): `AssertionError: promise resolved "{ …(5) }" instead of rejecting` en el `expect(...).rejects` de la segunda verificación.

**Causa:** el test lanza la primera verificación sin esperarla y después duerme 550 ms fijos, con un vencimiento de 400 ms. Supone que a los 550 ms la primera ya tomó el candado (`tomarCandado`, `modulos/sucesos/src/aplicacion/evidencias.ts:611`). Bajo carga, la primera todavía no lo tomó: la segunda (de la CNRT) lo toma, termina íntegra y la promesa se resuelve en vez de dar 409 `verificacion-en-curso`. No es una falla del candado ni de su renovación (`evidencias.ts:805`).

## Criterio de aceptación

- El test espera, consultando la base y sin dormir un tiempo fijo, a que la fila del candado de esa verificación exista en `verificaciones_del_expediente`. Recién desde ahí deja pasar más que el vencimiento antes de pedir la segunda verificación.
- Ningún assert ni el título del test cambian: sigue exigiendo el 409 `verificacion-en-curso`, que la primera termine íntegra y una sola verificación auditada.
- Si hace falta un ayudante para esperar el candado, va en el mismo archivo de test o en `modulos/sucesos/src/entorno.test-utils.ts` solo si ninguna PR abierta lo toca. Si lo toca, va en el archivo de test.
- Evidencia en Notas: el test corre diez veces seguidas en verde con carga (por ejemplo, `pnpm vitest run` de ese archivo en paralelo con otros dos de sucesos). Con el sueño fijo de antes, se muestra una corrida en rojo si se pudo reproducir.
- `pnpm verificar` en verde.

## Fuentes

- Log del CI de la #390 (T1-355), 2026-12-18.
- Código en `origin/desarrollo`: el test en `evidenciasYMedidasAcotadas.test.ts:642-672`; el candado en `modulos/sucesos/src/aplicacion/evidencias.ts:607-640` y su renovación en `:805`.

## Notas

- Creada por la sesión principal el 2026-12-18 dentro de la PR de plan T1-355: el test frenó el CI de una PR que no toca código. Reemplaza la fila de la sección e del handoff sobre ese test.
- Automática: cambia el armado del test, no sus asserts ni su título.
- **Segunda causa (dato de la sesión principal, no se leyó el log):** el 2026-12-24 el test frenó el CI de la #429 (corrida 51504882062) con 409 `verificacion-vencida`: la primera verificación perdió el candado. Con un vencimiento de 400 ms y lecturas de 250 ms quedaban unos 150 ms para que llegara la renovación o el cierre.
- **Plan y hecho (2026-12-24):** solo cambia el armado del test. (1) `candadoTomado`, en el mismo archivo, consulta `verificaciones_del_expediente` hasta ver la fila y después hasta que el reloj de la base pasa `tomada_en` más el vencimiento. (2) El vencimiento del test pasa de 400 ms a 5 s y las dos primeras lecturas duran 0,35 del vencimiento: cada renovación tiene unos 3 s de margen. (3) La tercera lectura espera a que el test la suelte, así la primera verificación sigue en curso cuando se pide la segunda. El título y los asserts son los mismos; el tope del test pasa de 15 a 45 s, y ahora tarda unos 5 s.
- **Rojo y verde con demoras inyectadas (no se commitean):** con la tabla del candado bloqueada 700 ms, el test anterior falla con `promise resolved "{ …(5) }" instead of rejecting` y el nuevo pasa. Con el proceso trabado 500 ms a los 620 ms, el anterior falla con `verificacion-vencida` y el nuevo pasa; el nuevo también pasa con 2,5 s de traba a los 4,9 s. Solo con carga de CPU el anterior no falló en seis corridas.
- **El test sigue detectando la falla que cuida:** con la renovación anulada en `evidencias.ts` (cambio temporal, revertido), el nuevo queda en rojo.
- **Diez corridas seguidas en verde con carga:** el archivo junto con `altaPropia.test.ts` y `avisos.test.ts`, `--maxWorkers=3`, 67 tests cada vez, con carga media de entre 14 y 19 en 4 núcleos (seis procesos de CPU propios durante los primeros 9 minutos, más los otros agentes).
- **¿Falla real de la renovación?** No se encontró, leyendo `evidencias.ts`. La renovación ocurre antes de cada lectura, no durante: una sola lectura más larga que lo que le queda al candado lo pierde y da 409 sin auditar, como ya dice el comentario de `vencimientoDeVerificacionMs`. En producción el vencimiento es de 30 minutos y el cliente del almacén tiene `requestTimeout` de 30 s. No se probó con archivos grandes ni con un almacén lento de verdad.
- **Sin cumplir:** la revisión con subagentes independientes no se hizo, porque esta sesión no tiene herramienta para lanzarlos; el diff lo revisó solo quien lo escribió.
- **Actualización (2026-12-24):** la revisión independiente se hizo después, sobre `a0d01fb`, sin hallazgos.
- **Verificación:** los pasos de `pnpm verificar` corridos por separado. Lint, tipos, límites y trazabilidad en verde. La primera corrida de la suite con cobertura dio 9 fallos en dos archivos que esta tarea no toca, y la segunda, con menos carga, quedó en verde (510 archivos, 6402 tests).
- **Otro test intermitente, sin arreglar acá:** «REQ-SUC-034: vuelve a leer el tablero solo cada tanto y muestra lo nuevo sin recargar» (`modulos/sucesos/src/web/TableroDeSucesos.test.tsx:308`) falló en la primera corrida de la suite y en una de tres corridas solo: espera ver un suceso y ya hay dos, con un refresco de 30 ms. Conviene otra tarea. Los otros 8 fallos fueron de `apps/datos-de-prueba/src/cargarConRed.test.ts`, todos de unos 60 s (6 informados como tiempo agotado); solo, ese archivo pasó entero.
- **Actualización:** ese test tiene su tarea, [T1-415](T1-415-sucesos-el-test-del-refresco-del-tablero-no-depende-de-la-carga-de-la-maquina.md).
