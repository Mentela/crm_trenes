---
id: T1-258
titulo: Red ferroviaria: la carga de conformidades no espera el candado y el intento rechazado no se pierde
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-210]
requisitos: [REQ-RED-022, REQ-RED-023]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #254 (T1-210, `origin/tarea/T1-210`, `1a0c7ed`), sesión del 2026-12-09, que dio la PR por «Lista» y pidió estos ajustes por delegación de Lorenzo (`plan/decisiones.md`).

En `modulos/red-ferroviaria/src/aplicacion/conformidades.ts`, `conLaCargaDeLaLinea` (líneas 522 a 541) toma una conexión del pool y espera sin límite `pg_advisory_lock` (línea 533) mientras otra carga de la misma línea sube sus PDF y guarda: cada pedido que llega mientras tanto retiene una conexión, y unos pocos agotan el pool de la API (hallazgo medio). Además, tres hallazgos bajos.

## Criterio de aceptación

- **Sin espera del candado (medio).** `conLaCargaDeLaLinea` usa `pg_try_advisory_lock` con la misma clave (`red_ferroviaria.carga-de-conformidades/<linea>`): si no lo consigue, suelta la conexión y lanza un `ErrorDeDominio` 409 de código propio (por ejemplo `carga-en-curso`, «hay otra carga de conformidades de esta línea en curso; reintentá»), antes de subir nada. Dentro de una transacción del llamador, lo mismo con `pg_try_advisory_xact_lock` en lugar de `candadoDe("carga-de-conformidades", …)` (línea 528). El candado se suelta al final, falle o no, como ahora. Test con REQ-RED-023 en el título: dos cargas simultáneas de la misma línea, la primera retenida en `subir` por un almacén de prueba que espera una promesa; la segunda responde 409 `carga-en-curso` sin llamar a `subir` y sin registro en `auditoria.registro`; al liberar la primera, se registra. El tramo «dos pedidos a la vez» del test de la línea 593 de `conformidades.test.ts` (hoy espera `correccion-ya-conforme`) pasa a este caso determinista, con estado y código exactos y sin asserts más débiles; la explicación va en la PR. Una segunda carga después de la primera sigue dando 409 `correccion-ya-conforme` (test de la línea 476).
- **Índices de los 422 en las posiciones del pedido (bajo).** Todo error `discrepancias/<i>` nombra la posición en la lista que mandó el llamador, no en una lista filtrada, sin repetidos u ordenada. Hoy `huellaDeLasCorrecciones` (líneas 443 a 455) quita los repetidos con `new Set(...)` antes de `correccionesDeLaLinea` (líneas 283 a 309), así que en `[A, A, X]` con X de otra línea el error sale en `discrepancias/1` y no en `discrepancias/2`; y `exigirQueTengaEfecto` (línea 346) busca la posición con `indexOf` sobre `datos.discrepancias`, normalizada por `validarConformidad` (`src/dominio/inventarioDeInicio.ts`, líneas 794 a 803). La tarea elige: rechazar el repetido como `validarConformidad` («Sin repetir», en su posición) o conservar las posiciones originales. Tests con REQ-RED-023 en el título, en `huellaDeLasCorrecciones` y en `registrarConformidadDeCorrecciones`, con la discrepancia mala fuera de la primera posición y detrás de un repetido o de un id con ceros a la izquierda: el `campo` es exactamente `discrepancias/<posición en el pedido>`.
- **El intento rechazado no se pierde (bajo).** `auditarIntentoRechazado` (líneas 551 a 584) audita `rechazar-conformidad-de-correcciones` con el mismo `db` del pedido: si el llamador pasó su propia transacción y se revierte, el registro de los PDF que quedaron en COMPLIANCE se va con ella. Pasa a ir en su propia transacción sobre una conexión propia (la raíz), o la función rechaza una transacción del llamador con un error de uso, como `verificarParaTerceros` en T1-212; la elección y la firma quedan en `SPEC.md`. Test con REQ-RED-023 en el título: con una transacción del llamador que se revierte después de un fallo posterior a subir un PDF (por ejemplo, el almacén que devuelve otra huella del test de la línea 593), el registro del intento sigue en `auditoria.registro` leído con otra conexión, o la llamada con transacción se rechaza sin subir nada.
- **El fallo de esa auditoría no se descarta en silencio (bajo).** El `catch {}` de la línea 580 («Prevalece el error del pedido») deja visible el fallo: el error que se lanza sigue siendo el del pedido (mismo código y estado), y el de la auditoría queda en un log que el caso de uso recibe por sus dependencias o encadenado en ese error (por ejemplo `cause` o una propiedad documentada). Test: con una auditoría que falla, el llamador recibe el error original y el fallo de la auditoría se ve en el log de prueba o en el error.
- **La nota de la línea 49 de T1-210.** En `origin/tarea/T1-210` la nota dice que queda pendiente, fuera del alcance, la fila de `plan/decisiones.md` «Pendientes de revisar» con el criterio del plazo de la conformidad. No es así: la misma PR #254 agregó esa fila («Conformidad de BCyL o la CNRT cargada tarde…», 422 `fuera-de-termino`) en «Aceptadas por delegación», no en «Pendientes de revisar». Se corrige en el archivo de T1-210 (en `desarrollo` si ya está integrada): la fila ya está y en qué sección; lo que sigue pendiente es pasarle el almacén al plugin desde `apps/api` (T1-259) y las rutas HTTP del informe inicial.
- Ningún test existente se afloja salvo el cambio explicado del test de la línea 593. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #254 (T1-210), sesión del 2026-12-09: un hallazgo medio y tres bajos.
- REQ-RED-022 y REQ-RED-023; contrato 6.1.1 a 6.1.6 y 34.3; ADR 0017 (A + D) y ADR 0002.
- Verificado contra `origin/tarea/T1-210` (`1a0c7ed`): `modulos/red-ferroviaria/src/aplicacion/conformidades.ts` (`correccionesDeLaLinea`, líneas 283 a 309; `exigirQueTengaEfecto`, línea 346; `huellaDeLasCorrecciones`, líneas 443 a 455; `registrarConformidadDeCorrecciones`, líneas 473 a 512; `conLaCargaDeLaLinea`, líneas 522 a 541; `auditarIntentoRechazado`, líneas 551 a 584), `src/aplicacion/conformidades.test.ts` (líneas 476 y 593), `src/dominio/inventarioDeInicio.ts` (`validarConformidad`, línea 783), `plan/decisiones.md` y la tarea T1-210 (Notas, línea 49).

## Notas

- Creada por T1-255 (2026-12-09). Humana, como T1-210: la conformidad decide qué correcciones entran en la línea de base del contrato 9.6.7 (efecto legal) y cambia un test de T1-210. Depende de T1-210 (PR #254, sin integrar).
- T1-211 (`depende: [T1-71, T1-210]`) toca el mismo módulo y casos de uso del informe inicial: si se toman a la vez, la segunda se rebasa sobre la primera.
