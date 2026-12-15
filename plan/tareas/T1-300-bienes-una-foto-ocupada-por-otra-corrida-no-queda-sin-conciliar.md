---
id: T1-300
titulo: Bienes: una foto que la otra corrida tenía con el candado de la línea no queda sin conciliar (intermitente de REQ-BIE-005)
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-206]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

El test `REQ-BIE-005: dos corridas en paralelo no concilian dos veces la misma foto` (`modulos/bienes/src/aplicacion/conciliacionDeFotos.test.ts`, línea 362) falla de forma intermitente en la corrida completa de `pnpm verificar` (dos veces en local el 2026-12-14, con `expected [] to have a length of 1`): una foto pendiente no queda guardada ni fallida en ninguna de las dos corridas. Puede frenar el CI de cualquier PR, así que vuelve a la etapa (corte de alcance del 2026-12-10).

**Causa raíz** (diagnóstico del 2026-12-14, reproducido con carga: 1 foto perdida en 240 vueltas, y confirmado por un verificador independiente): el defecto es del **código**, no del test. Las tres fotos del test son de la misma línea. La corrida B toma la foto Z, pide el candado de la línea sin esperar (`candadoDelInformeSinEsperar`, `observaciones.ts`, líneas 122 a 127) mientras la corrida A lo tiene, recibe `ocupado` (`conciliacionDeFotos.ts`, línea 150), devuelve `pendiente` (línea 269) y mete Z en `vistas` (línea 298), así que no la vuelve a intentar. A termina, busca la próxima pendiente con `for update skip locked` (líneas 205 a 220) antes de que B confirme la transacción que todavía tiene la fila Z bloqueada, la saltea y termina. Z queda solo en `B.pendientes`. REQ-BIE-005 (nunca dos veces) no se viola, pero una foto se abandona por un choque de candado de milisegundos y espera una hora a la corrida siguiente.

## Criterio de aceptación

- **El test no se toca.** El arreglo va en `conciliacionDeFotos.ts`: `ocupado` deja de ser final dentro de la corrida y se reintenta en el **orden canónico** (primero el candado, después la fila), el mismo del reintento de T1-204 y de `observacionParaFotos`, para no abrir un bloqueo mutuo:
  1. `conciliarUna` devuelve un resultado propio (por ejemplo `ocupada`) cuando el candado está tomado;
  2. para una `ocupada`, el bucle abre una transacción nueva que toma el candado de la línea **esperando** (`pg_advisory_xact_lock`, la clave de `candadoDelInforme`), y después vuelve a elegir **esa** foto por id (`estado = 'pendiente'`, la misma antigüedad, `for update skip locked`);
  3. si la consigue, la concilia (el candado es reentrante en la sesión) y queda guardada o fallida; si no, es porque la otra corrida la cerró o la tiene: queda en `pendientes`.
  Una foto nunca se concilia dos veces y nunca se abandona solo por el candado de la corrida hermana.
- **Test determinista nuevo** con `REQ-BIE-005` en el título: una transacción aparte tiene el candado de la línea y lo suelta después de un momento; una corrida termina con la foto **guardada** (no en `pendientes`). Falla sin el arreglo.
- El test intermitente pasa en bucle con carga (por ejemplo 30 corridas del archivo con otros `vitest` en paralelo); la PR muestra el comando y el resultado.
- Se actualizan el comentario de cabecera de `conciliacionDeFotos.ts` (líneas 17 a 20) y `modulos/bienes/SPEC.md`: «ocupado → se reintenta con el candado esperado y después la fila».
- Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- REQ-BIE-005; [T1-206](T1-206-bienes-conciliar-fotos-pendientes.md) (paso 3: «si está ocupado, la foto sigue pendiente para la próxima corrida», que este arreglo acota a la otra corrida cerrándola).
- `origin/desarrollo` (`5f4cf00`): `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` (líneas 146 a 158, 205 a 230, 267 a 277 y 286 a 305), `conciliacionDeFotos.test.ts` (350 a 365) y `observaciones.ts` (122 a 127).
- Fallas locales del 2026-12-14 en las verificaciones de T1-287 (dos corridas completas de `pnpm verificar`).

## Notas

- Creada el 2026-12-14 por [T1-296](T1-296-plan-seguimientos-de-las-pr-305-a-308-y-el-intermitente-de-la-conciliacion-de-fotos.md).
- **Humana:** depende de T1-206, humana (instrucción 9 de T0-30), y toca la conciliación de evidencias de las observaciones.
- La fila de la sección e de `plan/handoff-cierre.md` del 2026-12-14 sobre `conciliacionDeFotos.ts:286-305` (un error inesperado en una foto) es otro caso del mismo bucle: si la tarea lo resuelve de paso, lo dice y la fila se marca.
