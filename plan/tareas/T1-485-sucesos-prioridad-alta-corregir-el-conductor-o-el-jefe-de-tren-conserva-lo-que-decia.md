---
id: T1-485
titulo: Sucesos: prioridad alta: corregir el conductor o el jefe de tren conserva lo que decía
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-473]
requisitos: [REQ-SUC-016, REQ-SUC-017, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Corregir el nombre o el legajo del conductor o del jefe de tren pisa la fila de `personas_del_suceso` (`guardarPersona`, `src/aplicacion/sucesos.ts`). Lo que decía antes no queda en ninguna parte y la auditoría no dice que ese dato cambió. Además, mandar solo el nombre borra el legajo, y al revés, sin aviso. **Tiene que estar antes de cargar datos reales:** lo pisado no se recupera.

## Criterio de aceptación

- El valor anterior del nombre y del legajo va a `sucesos.textos_de_la_auditoria` ([T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md)), en la misma transacción. La auditoría dice qué dato cambió y de quién, con «[reservado]» y el id de la fila; nunca el valor ni su huella.
- Si el pedido no trae el nombre o el legajo, se conserva el que había. `null` explícito en `nombre` o en `legajo` lo borra, y lo borrado también queda en la tabla. Un `nombre` o un `legajo` igual al guardado cuenta como una corrección: sube la versión, publica el evento y queda auditado, sin valor en la tabla. `{}` no hace nada.
- `conductor: null` y `jefeDeTren: null` siguen como hoy: equivalen a no mandarlos, y los tests que lo fijan en `personasDelAviso.test.ts` no cambian.
- Si al borrar no queda ningún dato que identifique a la persona, responde 422 y no guarda nada. Hoy se ignora sin avisar (`personaONula`).
- Con el arrollamiento ya registrado, corregir solo el nombre no da 409. Todo pedido que trae el legajo del conductor da el mismo 409, también si es el guardado.
- El expediente con los datos reservados lleva esos valores anteriores; sin ellos, no. El evento no los lleva.
- Dos correcciones a la vez no pierden ningún valor, con test. Se respeta el orden de candados del módulo.
- Tests por ruta vistos en rojo. OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.4.2 y 24.3.3; Ley 25.326; REQ-SUC-016, REQ-SUC-017 y REQ-PLA-003.

## Notas

- **Sensible, prioridad alta:** datos personales y prueba de un suceso.
- Pedida por la sesión de revisión en la PR #490, 2026-12-25. Ningún texto pide literalmente guardar el valor anterior de un dato: es la lectura de esa sesión de los artículos citados.
- Qué pasa con los `null`, con la persona que queda sin datos y con el legajo del arrollamiento lo decidió la sesión de revisión en la PR #493.
- Vista leyendo el código, sin reproducir.
- **Dos criterios cambiaron en la PR #503**, los dos por la sesión de revisión, el 2026-12-25: decían que se comparaba el legajo que queda y que guardar lo mismo no agregaba nada. Las dos cosas dejaban averiguar un dato reservado probando, sin rastro (Ley 25.326, arts. 9 y 10; es la regla de T1-327).

### Plan seguido

1. Un test por la API, como `crm_app`, para cada criterio y para las dos personas, en rojo: `src/http/correccionDePersonas.test.ts`.
2. La persona pasa a su propio archivo, `src/aplicacion/personasDelAviso.ts`, y la edición la compara con la guardada antes de escribir.
3. El valor anterior va por `auditarCambio`, el mismo mecanismo de T1-473.
4. OpenAPI y `SPEC.md`.

### Hecho

- **Valor anterior:** al corregir o borrar el nombre o el legajo, lo que decía va a `sucesos.textos_de_la_auditoria` en la misma transacción. No hizo falta migración: la 0035 queda libre.
- **Auditoría:** además del registro del suceso hay uno de la persona, `modificar` sobre `sucesos.persona/<id>`, con el suceso, el rol, «[reservado]» en cada dato y, en `antes.textosGuardados`, cuál cambió y el id de la fila. Es un registro aparte porque así la fila guardada toma la conservación de la persona y no la del suceso. Si la persona faltaba y se carga en la edición, queda como `crear`.
- **Lo que no viene se conserva.** `null` o un texto vacío dentro de la persona borra ese dato. Un texto vacío ya valía como `null` en el módulo.
- **Sin ningún dato:** 422, sin guardar nada del pedido. Si la persona no estaba cargada y el pedido trae los dos vacíos, no hay nada que borrar: se ignora, como antes.
- **Guardar lo mismo:** cuenta como una corrección. Sube la versión, publica el evento con ese campo y deja el registro de la persona, sin valor pisado. La respuesta y el evento son iguales a los de un dato distinto. Solo `{}` y `null` no hacen nada.
- **Arrollamiento:** con el arrollamiento registrado, corregir o borrar solo el nombre entra. Todo pedido que trae el legajo del conductor da el mismo 409, y se rechaza antes de leer a la persona guardada. La función pasó de `exigirLegajoDelArrollamiento` a `exigirSinArrollamientoParaElLegajo`.
- **Dos correcciones a la vez:** la edición ya bloquea el suceso antes de leer (`FOR UPDATE`), y la persona se lee después, así que el orden de candados no cambia. El test toma el suceso desde otra conexión, comprueba que las dos esperan, y exige que entre una, que la otra responda 409 y que al repetirla estén los dos valores pisados. Sin ese bloqueo, el test falla.

### Quién escribe o borra `personas_del_suceso`

| Camino | Qué hace | Valor anterior |
| --- | --- | --- |
| Edición del suceso (`editarSuceso`) | Agrega o corrige el conductor y el jefe de tren | Lo conserva: es el único que pisa |
| Alta del suceso (`registrarSuceso`) | Agrega | No lo necesita: no había nada |
| `POST /sucesos/:id/personas` (`registrarPersona`) | Agrega testigos, víctimas y demás; no hay ruta para corregirlos | No lo necesita |
| Avisos, comunicaciones, arrollamiento, lectura reservada, exportación y verificación del alta | Solo leen | No lo necesita |
| Normalización, paso a informado y cierre | No tocan la tabla | No lo necesita |
| Datos de prueba | Cargan por la API, con el alta y con `POST /sucesos/:id/personas`; no corrigen | No lo necesita |
| Borrado | Ninguno: la base rechaza el `DELETE` y `crm_app` no tiene ese permiso | No lo necesita |

Dos tests (`danos.test.ts` y `apps/web/src/onceDatosDePrueba.test.ts`) cambian la tabla con SQL directo para armar su escenario; no pasan por la aplicación.

### La pantalla

No hizo falta tocarla. Ninguna pantalla edita un suceso con `PATCH /sucesos/:id`. La única que manda el conductor y el jefe de tren es la del aviso nuevo, que es el alta: manda `{ nombre }` con lo escrito, o `null` si el campo está vacío, y el alta no cambió.

### Asserts existentes que cambiaron

Ninguno. Los de `personasDelAviso.test.ts` siguen iguales y en verde.

### Sin cumplir o sin probar

- Lo corregido antes de esta tarea no se guardó y no se recupera. Hoy son datos de prueba.
- El alta no deja un registro de auditoría de la persona, igual que antes.
- Quien lee la auditoría ve si una corrección pisó un valor (figura o no `textosGuardados`), pero no cuál. Lo aceptó la sesión de revisión en la PR #503.
- `pnpm verificar` entero, con cobertura, queda para el CI: el equipo es compartido. Sin pantallas tocadas, no se corrió Playwright.

### A la vista, sin tocar

- El filtro que frena un texto con datos personales antes de mandarlo (`personasReservadasDe`, en `avisos.ts`) compara con los datos de hoy. Después de corregir un nombre, un texto con el nombre anterior ya no se frena. Antes de esta tarea pasaba lo mismo. Va en otra tarea si se quiere.
- El 422 de borrar un dato dice si la persona tiene cargado el otro, no cuál es. La sesión de revisión lo aceptó.
- Un nombre o un legajo con el carácter nulo (`\u0000`) responde 500 en el alta y en la edición, sin mostrar el dato. Es de antes: lo rechaza la base.

### Verificación

- En rojo antes del código: 26 de los 27 tests de la primera versión; el otro comprueba que la API atiende como `crm_app`. Los seis de «mandar lo que ya estaba» y el del arrollamiento, en rojo con el código anterior a los dos criterios nuevos.
- Con código de salida 0, por separado: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites` y `pnpm trazabilidad`.
- `npx vitest run modulos/sucesos --maxWorkers=2`: 1975 tests en verde, 114 archivos.
- `apps/datos-de-prueba` completo, `apps/web/src/onceDatosDePrueba.test.ts` y tres de `apps/api` (`openapi`, `composicion` y `registro`): 974 en verde, 14 archivos.
- Tres cambios a propósito en el código hacen fallar los tests: quitar el bloqueo del suceso, comparar el legajo del pedido y tomar la conservación del suceso.

**Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre el commit 460ba2c, sin hallazgos críticos ni altos. De uno medio y del pedido de la sesión de revisión salieron los dos criterios nuevos, con sus tests vistos en rojo. De uno bajo, que el OpenAPI y la nota digan que lo corregido sale también en la exportación completa.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** al corregir o borrar el nombre o el legajo del conductor o del jefe de tren, lo que decía antes se guarda en la tabla reservada del módulo. La auditoría dice qué dato cambió, si es el conductor o el jefe de tren, quién lo cambió y el id de lo guardado, sin el valor. Mandar solo el nombre ya no borra el legajo, ni al revés. Si al borrar no queda ni nombre ni legajo, se rechaza. Con un arrollamiento registrado se rechaza cualquier pedido que traiga el legajo del conductor, para que nadie lo averigüe probando. Por lo mismo, mandar un nombre o un legajo igual al guardado se registra como una corrección más. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** son datos personales (Ley 25.326) y prueba de quién conducía el tren en un suceso. Antes, lo corregido se perdía sin aviso.
- **Qué mirar:** si alguien carga por error a una persona que no tuvo nada que ver y después lo corrige, el nombre equivocado queda guardado y sale en el expediente que se entrega a una autoridad y en la exportación completa del final de la concesión, cuando llevan los datos reservados. ¿Está bien que la autoridad reciba también ese nombre?
- **Si está mal:** para que no salga en el expediente se cambia el filtro `textosDeLaAuditoria` de `modulos/sucesos/src/aplicacion/exportacion.ts`, sin migración y sin tocar lo guardado; la exportación completa no pasa por ese filtro y pide otro cambio, en el worker. Un expediente ya entregado no se puede retirar. Lo guardado no se puede borrar ni corregir, porque la base lo rechaza: para suprimir un nombre hace falta una migración que lo permita.
