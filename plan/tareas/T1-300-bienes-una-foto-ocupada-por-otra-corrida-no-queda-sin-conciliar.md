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

- **El test no se toca.** El arreglo va en `conciliacionDeFotos.ts`: `ocupado` deja de ser final dentro de la corrida y se reintenta en el **orden canónico** (fila del bien `FOR SHARE`, candado de la línea, fila de la foto; ver «Orden canónico, citado bien», abajo), el mismo de `observacionParaFotos` y del reintento de T1-204, para no abrir un bloqueo mutuo:
  1. `conciliarUna` devuelve un resultado propio (por ejemplo `ocupada`) cuando el candado está tomado;
  2. para una `ocupada`, el bucle abre una transacción nueva que toma el bien `FOR SHARE` y después el candado de la línea **esperando**, con `lock_timeout` (`pg_advisory_xact_lock`, la clave de `candadoDelInforme`), y después vuelve a elegir **esa** foto por id (`estado = 'pendiente'`, la misma antigüedad, `for update skip locked`);
  3. si la consigue, la concilia (el candado es reentrante en la sesión) y queda guardada o fallida; si no, es porque la otra corrida la cerró o la tiene: queda en `pendientes`.
  Una foto nunca se concilia dos veces y nunca se abandona solo por el candado de la corrida hermana.
- **Orden canónico, citado bien (revisión de la PR #309, bajo):** el orden de `observacionParaFotos` (`observaciones.ts`) y del reintento de fotos de T1-204 (`agregarFotos`) no es «candado, después fila»: es **fila del bien `FOR SHARE`** (`observacionAutorizada` → `bienAutorizado` con `bloquear`) → **candado de la línea** (`exigirObservable` → `candadoDelInforme`) → **filas de las fotos** (`pendientesConHuella`, `for update`). El reintento sigue ese mismo orden: con el id de la observación de la foto `ocupada`, toma primero el bien `FOR SHARE` (`bienDeLaObservacion`), después el candado esperando y después la foto por id. El comentario de cabecera, `SPEC.md` y la PR lo citan así, por símbolo y no por número de línea.
- **Cota del reintento (revisión de la PR #309, bajo):** cada foto `ocupada` se reintenta **una sola vez** por corrida (constante con nombre, por ejemplo `REINTENTOS_DE_UNA_FOTO_OCUPADA = 1`, con su porqué); si el reintento tampoco la consigue, queda en `pendientes` para la corrida siguiente. Test: con el candado tomado por otra transacción durante toda la corrida, la foto queda en `pendientes` después de un solo reintento, y la corrida termina.
- **Plazos con el candado tomado (revisión de la PR #309, medio):** el reintento espera el candado con `set local lock_timeout` (constante con nombre, del orden de segundos, con su porqué: el cierre del informe y las cargas de fotos de esa línea esperan detrás). Si vence (`55P03`), la foto queda en `pendientes`, la corrida sigue con las demás y no sale ningún error. Además, la E/S al almacén (`buscarEnElAlmacen`: `consultar` y `leer`) **no** se hace mientras se tiene el candado sin un plazo: o se hace antes de tomarlo (la búsqueda no depende del candado) o lleva un plazo con nombre (`AbortSignal` o equivalente) más corto que el `lock_timeout` de quien espera detrás; la tarea elige y lo explica en el comentario de cabecera. Tests deterministas con `REQ-BIE-005` en el título: (1) otra transacción retiene el candado más que el `lock_timeout`: la foto queda en `pendientes` y la corrida termina sin error; (2) con un almacén de prueba que no responde, el candado de la línea se libera antes del plazo (una transacción aparte lo consigue) y la foto sigue `pendiente`.
- **Test determinista nuevo** con `REQ-BIE-005` en el título: una transacción aparte tiene el candado de la línea y lo suelta después de un momento; una corrida termina con la foto **guardada** (no en `pendientes`). Falla sin el arreglo.
- El test intermitente pasa en bucle con carga (por ejemplo 30 corridas del archivo con otros `vitest` en paralelo); la PR muestra el comando y el resultado.
- Se actualizan el comentario de cabecera de `conciliacionDeFotos.ts` (líneas 17 a 20) y `modulos/bienes/SPEC.md`: «ocupado → se reintenta una vez: el bien `FOR SHARE`, el candado esperado con `lock_timeout` y después la fila».
- Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- REQ-BIE-005; [T1-206](T1-206-bienes-conciliar-fotos-pendientes.md) (paso 3: «si está ocupado, la foto sigue pendiente para la próxima corrida», que este arreglo acota a la otra corrida cerrándola).
- `origin/desarrollo` (`5f4cf00`): `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` (líneas 146 a 158, 205 a 230, 267 a 277 y 286 a 305), `conciliacionDeFotos.test.ts` (350 a 365) y `observaciones.ts` (122 a 127).
- Revisión de la PR #309 (T1-296), sesión del 2026-12-14/15 sobre `832a62f`: `lock_timeout` y plazo de la E/S al almacén con el candado tomado (medio); cota al reintento y cita del orden canónico (bajos). `modulos/bienes/src/aplicacion/observaciones.ts` (`observacionParaFotos`, `observacionAutorizada`, `exigirObservable`, `pendientesConHuella`, `agregarFotos`) y `comun.ts` (`bienAutorizado`, `forShare`).
- Fallas locales del 2026-12-14 en las verificaciones de T1-287 (dos corridas completas de `pnpm verificar`).

## Notas

- Creada el 2026-12-14 por [T1-296](T1-296-plan-seguimientos-de-las-pr-305-a-308-y-el-intermitente-de-la-conciliacion-de-fotos.md).
- **Humana:** depende de T1-206, humana (instrucción 9 de T0-30), y toca la conciliación de evidencias de las observaciones.
- Ajustada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md) (revisión de la PR de plan #309): plazos con el candado tomado (medio), cota del reintento y cita corregida del orden canónico (bajos).
- La fila de la sección e de `plan/handoff-cierre.md` del 2026-12-14 sobre `conciliacionDeFotos.ts:286-305` (un error inesperado en una foto) es otro caso del mismo bucle: si la tarea lo resuelve de paso, lo dice y la fila se marca.
