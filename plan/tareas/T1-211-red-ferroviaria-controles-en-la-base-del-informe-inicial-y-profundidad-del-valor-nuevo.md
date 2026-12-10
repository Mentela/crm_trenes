---
id: T1-211
titulo: Red ferroviaria: la base rechaza relevamientos y cierres anteriores a la TdP y el valor nuevo tiene profundidad acotada
etapa: 1
modulo: modulos/red-ferroviaria
estado: bloqueada
depende: [T1-71, T1-210]
requisitos: [REQ-RED-023]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #215 (T1-71, integrada en `91b15b7`), sesión del 2026-12-02:

- **Controles en la base.** `registrarDiscrepancia` rechaza con 422 un `relevadoEl` anterior a la TdP y `cerrarInformeInicial` un `cerradoEl` anterior a la TdP o a la última discrepancia relevada (`src/aplicacion/inventarioDeInicio.ts`). Son dos reglas de origen distinto: el límite de la TdP (relevamiento y cierre) es el criterio conservador pendiente del asesor (`plan/decisiones.md`, «Pendientes de revisar», fila «Cierre o relevamiento del informe inicial anterior a la TdP»); el del cierre anterior a la última discrepancia relevada es regla vigente de T1-71 (contrato 6.1.3 y 6.3.5: un cierre retroactivo dejaría fuera de término lo ya relevado), no está pendiente del asesor, y esta tarea solo la replica en la base. Solo lo controla la aplicación: la migración `0016-inventario-de-inicio-y-discrepancias.sql` solo tiene el trigger `fuera_de_termino` (rechaza una discrepancia con el informe ya cerrado) y la inalterabilidad.
- **Bajo: profundidad del valor nuevo.** `camposQueLaBaseNoAdmite` (`src/dominio/inventarioDeInicio.ts`; la revisión la llamó `camposConNulo`) deja de mirar a más de `PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA` (32) niveles y rechaza la entrada. El valor nuevo de un atributo comparable es un escalar o un objeto chico (lo valida `erroresDelValorCorregido`), pero en un atributo no comparable puede llegar cualquier JSON anidado hasta ese tope.

## Criterio de aceptación

- Migración nueva (no se edita la 0016) con triggers que cite el contrato 6.1.1 y 6.3.5: un INSERT en `discrepancias_del_informe_inicial` con `relevado_el` anterior a la `fecha_de_tdp` del inventario de inicio de su línea, o sin inventario de inicio de la línea, se rechaza; un INSERT en `cierres_del_informe_inicial` con `cerrado_el` anterior a la `fecha_de_tdp` o a la última `relevado_el` de la línea, también (la segunda condición replica la regla vigente de T1-71, contrato 6.1.3 y 6.3.5; la primera, el criterio pendiente del asesor). `errcode` y mensaje como los de `rechazar_discrepancia_fuera_de_termino`. La aplicación sigue respondiendo 422 antes de llegar a la base; el trigger es la red de seguridad.
- La validación de la entrada acota la profundidad del `valorNuevo` de una corrección con una constante propia del dominio, mucho menor que 32 (por ejemplo 4), con un comentario que cite el motivo (un dato del pliego es un escalar o un objeto chico; contrato 6.1.5), y rechaza con 422 `discrepancia-invalida` en el campo `valorNuevo` un valor más hondo. `PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA` sigue para el resto de la entrada.
- Tests con REQ-RED-023 en el título: de la migración (`db/`), un INSERT directo con `relevado_el` anterior a la TdP, sin inventario de la línea, y un cierre anterior a la TdP o a la última discrepancia se rechazan; del dominio, un `valorNuevo` por encima del tope nuevo da 422 en `valorNuevo` y uno en el tope pasa. Si un test existente de la migración inserta filas que el control nuevo rechaza, la tarea no lo cambia: se detiene, lo anota en Notas y pasa a `bloqueada` (CLAUDE.md: los tests no se aflojan).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #215 (T1-71), sesión del 2026-12-02: seguimientos (controles en la base y, bajo, profundidad del valor nuevo).
- REQ-RED-023; contrato 6.1.1, 6.1.5 y 6.3.5.
- Verificado contra `origin/desarrollo` (`91b15b7`): `modulos/red-ferroviaria/src/aplicacion/inventarioDeInicio.ts` (`registrarDiscrepancia`, `cerrarInformeInicial`), `src/dominio/inventarioDeInicio.ts` (`PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA`, `camposQueLaBaseNoAdmite`), `db/migraciones/0016-inventario-de-inicio-y-discrepancias.sql` (`rechazar_discrepancia_fuera_de_termino`).

## Notas

- Creada por T1-209 (2026-12-02). Humana: toca las discrepancias del informe inicial, que fijan la línea de base del escudo del contrato 9.6.7 (dato con efecto legal), y la regla del cierre anterior a la TdP está pendiente del asesor.
- Si el asesor decide que el cierre o el relevamiento pueden ser anteriores a la TdP, la regla cambia en la aplicación y en el trigger a la vez.
- Va después de T1-210 (`depende`): las dos tocan las migraciones y los casos de uso del informe inicial, y así no se pisan dos tareas humanas. Además da tiempo a que el asesor responda sobre la TdP antes de llevar ese límite a la base; si al tomarla la fila de «Pendientes de revisar» sigue abierta, el trigger replica igual el criterio conservador vigente en la aplicación.
- **Bloqueada (2026-12-10, corrida autónoma sobre `origin/desarrollo` `7c22fb7`).** Se cumple la condición de corte del criterio de aceptación: tests existentes de la migración insertan filas que el control nuevo rechaza, y los tests no se aflojan (CLAUDE.md). Prueba de impacto: con una migración `0018` provisoria que agrega los dos triggers (relevamiento no anterior a la TdP ni sin inventario de la línea; cierre no anterior a la TdP ni a la última `relevado_el`), `vitest run modulos/red-ferroviaria/src/db/inventarioDeInicio.test.ts modulos/red-ferroviaria/src/db/conformidades.test.ts` da `5 failed | 3 passed (8)`:
  - `src/db/inventarioDeInicio.test.ts`: `insertarDiscrepancia` usa `relevado_el = '2027-02-10'`, anterior a la `fecha_de_tdp` `2027-03-01` del inventario de `belgrano`, e inserta y cierra en `san-martin`, que no tiene inventario (su único INSERT falla a propósito por la huella). Caen «una corrección lleva el valor original y uno nuevo distinto…», «cerrado el informe inicial de la línea, la base rechaza…» y «una discrepancia asentada no se edita ni se borra».
  - `src/db/conformidades.test.ts` (T1-210): `insertarDiscrepancia` inserta en `belgrano` y otras líneas sin ningún inventario de inicio. Caen «REQ-RED-022: la conformidad y lo que cubre no se editan ni se borran…» y «REQ-RED-023: una corrección tiene a lo sumo una conformidad…».
  - Se descartó la migración provisoria: esta PR no lleva código del módulo. Tampoco se hizo la parte de la profundidad del `valorNuevo`, porque la tarea se bloquea entera.
- **Para destrabarla** (decide una persona): o se autoriza ajustar los datos de prueba de esos dos archivos (insertar el inventario de inicio de cada línea con una TdP anterior al `relevado_el` y al `cerrado_el` que usan, sin cambiar lo que afirman), o se divide la tarea: la profundidad del `valorNuevo` (solo dominio, sin conflicto con tests existentes) por un lado, y los triggers por otro después del ajuste de los datos de prueba. La fila «Cierre o relevamiento del informe inicial de la red anterior a la TdP» de `plan/decisiones.md` («Pendientes de revisar») sigue abierta a esta fecha.
