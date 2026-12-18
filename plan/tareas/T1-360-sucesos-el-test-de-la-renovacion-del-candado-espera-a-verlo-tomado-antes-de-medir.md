---
id: T1-360
titulo: Sucesos: el test de la renovación del candado de la verificación espera a ver el candado tomado antes de medir el vencimiento
etapa: 1
modulo: modulos/sucesos
estado: lista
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
