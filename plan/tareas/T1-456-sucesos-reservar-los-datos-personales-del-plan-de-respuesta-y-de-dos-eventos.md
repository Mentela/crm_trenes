---
id: T1-456
titulo: Sucesos: reservar los datos personales del plan de respuesta y de sus eventos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-359, T1-471, T1-473]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

[T1-359](T1-359-sucesos-el-expediente-para-la-autoridad-reserva-los-textos-y-datos-personales-que-faltan.md) dejó «por decidir» los textos del plan de respuesta que pueden nombrar a una persona. En la exportación general salen completos, también sin el rol. Tres clases de eventos publican datos parecidos: la medida registrada, los de capacitación y la versión del plan.

## Criterio de aceptación

- En la exportación general sin el rol salen «[reservado]»: `capacitaciones_del_pre.instructor` y `constancia`; `versiones_del_pre.responsable` y `motivo`; `coordinaciones_del_pre.constancia`; `cambios_significativos_del_pre.descripcion`; `contactos_de_emergencia.telefono` y `canal_alternativo`.
- De `simulacros_del_pre` se reservan `resultados`, `participantes[].nombre`, `acciones[].descripcion`, `acciones[].responsable` y `acciones[].evidencia.referencia`; el resto del objeto sale.
- Con el rol salen completos. Las demás de `COLUMNAS_POR_DECIDIR` pasan a públicas y la lista queda vacía o se quita.
- `sucesos.medida-registrada` no lleva `autoridad`. Los eventos de capacitación llevan hoy `instructor`: deja de salir, salvo que sea un cargo del catálogo, como el responsable de una medida. `sucesos.version-del-pre-registrada` deja de llevar `motivo`, y `responsable` va solo si es un cargo del catálogo. `SPEC.md` deja de decir que ese evento no tiene reservados. `sucesos.simulacro-registrado` y `sucesos.simulacro-actualizado` dejan de llevar `escenario` y `participantes[].nombre`, y los de recursos de auxilio, `base` si puede nombrar a una persona. Se revisa quién los consume, y la versión del evento sube si corresponde.
- La auditoría de esos registros tampoco copia los textos: versiones, coordinaciones, cambios significativos, contactos con su teléfono, recursos de auxilio, simulacros y capacitaciones pasan por `auditado` y `cambioAuditado`, con sus rutas en `RESERVADOS_EN_LA_AUDITORIA` (`src/dominio/textosEnLaAuditoria.ts`). El valor que una edición pisa va a la tabla reservada de [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md) y no queda en claro. Un test las recorre por la API, también editando, por ejemplo el teléfono de un contacto, y busca los valores de antes y de ahora en la auditoría y en el outbox.
- En `src/http/auditoriaSinTextos.test.ts` vuelven los dos asserts directos sobre `despues` que sacó T1-473: los asistentes de una capacitación y los textos del informe de investigación.
- En la API, la descripción de `incluirReservados` avisa que el expediente lleva también lo que decía cada texto del suceso antes de corregirlo. Las que dicen que el motivo de una lectura o de un pedido «queda en la auditoría» pasan a decir que queda guardado con el usuario y no se puede cambiar (`src/http/datosReservados.ts`, `src/http/esquemasDeExportacion.ts` y el detalle del 422 de `src/dominio/datosReservados.ts`). La de `src/http/esquemasDeDatosReservados.ts` no se toca acá: `apps/web/e2e` tiene una copia que un test compara, y las dos cambian en [T1-487](T1-487-sucesos-la-pantalla-avisa-que-lleva-el-expediente-y-donde-queda-el-motivo.md).
- `src/worker.test.ts` dice que el punto de entrada del worker no expone nada más del dominio, y hoy no lo prueba: acepta cualquier constante en mayúsculas y no mira los arrays. Pasa a exigir la lista exacta de lo que expone y qué es cada cosa.
- Tests vistos en rojo por cada campo. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; REQ-SUC-016.

## Notas

- **Sensible:** datos personales. Prioridad alta: tiene que estar antes de cargar datos reales del plan de respuesta.
- Pedida por la sesión de revisión en la PR #464, 2026-12-24.
- El evento de la versión del plan lo sumó la sesión de revisión en la PR #454, 2026-12-25.
- La auditoría y los eventos de simulacro salieron de la revisión de [T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md) (PR #480), 2026-12-25.

### Plan seguido

1. Un test por la API, como `crm_app`, con un valor propio en cada campo y casi todos editados, en rojo: `src/http/planSinTextos.test.ts`.
2. Las rutas en `TEXTOS_LIBRES` y en `RESERVADOS_EN_LA_AUDITORIA`, y los casos de uso del plan por `auditado` y `auditarCambio`.
3. Los ocho eventos sin esos textos, en su versión 2.
4. Las descripciones de la API, los dos asserts que faltaban, la lista exacta del punto de entrada del worker y `SPEC.md`.

### Hecho

- **Exportación general:** sin el rol salen «[reservado]» los campos que pide el criterio; con el rol, completos. `COLUMNAS_POR_DECIDIR` se quitó: las demás pasaron a `COLUMNAS_PUBLICAS`. Son `capacitaciones_del_pre.contenido`, `contactos_de_emergencia.denominacion`, `recursos_de_auxilio.descripcion` y `base`, `simulacros_del_pre.escenario` y `versiones_del_pre.constancia_cnrt`.
- **Auditoría:** las siete clases de registros del plan llevan «[reservado]» en todos sus textos que estaban por decidir, también en los que quedaron públicos en la exportación. De su tabla se pueden corregir; de la auditoría, no. T1-473 ya lo pedía para `contenido`.
- **Valor anterior:** al editar un contacto, un recurso, un simulacro o una capacitación, el texto pisado va a `sucesos.textos_de_la_auditoria` en la misma transacción. No hizo falta migración: la tabla ya admite filas por empresa, línea y ramal. Las versiones, las coordinaciones y los cambios significativos no se editan.
- **Dos correcciones a la vez:** entra una y la otra responde 409. Al repetirla con la versión nueva quedan guardados los dos valores pisados. Con test en las cuatro clases que se editan.
- **Participantes y acciones de un simulacro:** no tienen id, así que se comparan por su lugar en la lista. Si se quita uno del medio, los que se corren también se guardan, aunque sigan en su tabla.

### Eventos que cambiaron, y quién los consume

Los ocho pasaron a la versión 2, porque dejaron de llevar campos.

| Evento | Qué dejó de llevar |
| --- | --- |
| `sucesos.medida-registrada` | `autoridad` |
| `sucesos.version-del-pre-registrada` | `motivo`; `responsable` va solo si es un cargo del catálogo |
| `sucesos.capacitacion-registrada` y `sucesos.capacitacion-actualizada` | `contenido`; `instructor` va solo si es un cargo del catálogo |
| `sucesos.simulacro-registrado` y `sucesos.simulacro-actualizado` | `escenario` y `participantes[].nombre` (queda el `tipo` de cada uno) |
| `sucesos.recurso-de-auxilio-registrado` y `sucesos.recurso-de-auxilio-actualizado` | `base` (queda `baseKm`) |

- **Consumidores:** ninguno en el repositorio. Busqué cada nombre de evento, su constante y su tipo en todo el repo: solo aparecen en `modulos/sucesos` y en `plan/`. De los eventos de sucesos, `ambiente` escucha `sucesos.suceso-registrado` y `sucesos.suceso-actualizado`, y `red-ferroviaria`, `sucesos.cruce-irregular-cerrado`. Ninguno cambió. No hizo falta tocar otro módulo ni una app.
- **Sistemas externos:** un webhook suscripto a `*`, a `sucesos.*` o a uno de esos nombres recibe la versión 2. Las suscripciones se guardan en la base, así que una búsqueda en el código no las ve.
- **`contenido` no estaba en el criterio de los eventos.** Lo saqué porque la auditoría de la misma capacitación lo reserva, y dejarlo en el outbox lo volvía a copiar.

### Lo que ya estaba guardado

- No se tocaron los registros de auditoría ni los eventos del outbox anteriores. La auditoría es inalterable. Un evento de la versión 1 que todavía no se entregó sale con sus textos. Hoy son datos de prueba.

### Asserts existentes que cambiaron

- `src/http/planDeRespuesta.test.ts`: exigía `motivo: "Revisión por el nuevo puente"` en el evento de la versión del plan. Ahora exige que el evento no traiga ni `motivo` ni `responsable`. La respuesta de la API sigue exigiendo los dos.
- `src/http/investigacion.test.ts`: exigía `autoridad: "Vialidad"` en el evento de la medida. Ahora exige que no la traiga. La respuesta de la API la sigue exigiendo.
- `src/dominio/exportacion.test.ts`: la lista exacta de textos libres suma las seis tablas del plan.
- `src/http/auditoriaSinTextos.test.ts`: la autoridad de una medida se buscaba solo en la auditoría; ahora también en el outbox. Volvieron los dos asserts sobre `despues`: los asistentes de una capacitación y los textos del informe.
- `src/worker.test.ts`: aceptaba cualquier constante en mayúsculas y no miraba las listas. Ahora exige los nombres exactos y qué es cada uno, y que `suscriptores` y `tareas` estén vacíos. Con una constante de más, el test de antes pasaba y el nuevo falla.
- `src/http/expedienteReservado.test.ts`: el escenario suma el plan de respuesta, con un valor en cada campo nuevo. La clasificación ya no acepta «por decidir». Dos rutas de un mismo jsonb cuentan como una sola columna. Con `incluirReservados` exige además que del plan no salga ninguna fila.
- `src/dominio/textosEnLaAuditoria.test.ts`: la clasificación exige también las columnas del plan.

### Sin cumplir o sin probar

- Quedan en claro en la auditoría el título y la referencia del documento de una versión, y el operador de una coordinación. El operador va también en su evento. Ya eran columnas públicas desde T1-359 y el criterio no los nombra. Son textos libres.
- La exportación final del worker sin los reservados todavía saca completos los textos del plan de sus tablas: la reserva T1-469, que lee la lista que esta tarea amplía.
- El motivo de una lectura sigue diciendo «queda en la auditoría» en `src/http/esquemasDeDatosReservados.ts` y en la pantalla: es de T1-487.
- Acá no hay migración, así que la 0035 queda libre.

### Verificación

- `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites` y `pnpm trazabilidad`: en verde (código de salida 0), por separado.
- `npx vitest run modulos/sucesos --maxWorkers=2`: 1617 tests en verde, 112 archivos.
- `apps/worker` completo y los tests de `apps/api` y `apps/datos-de-prueba` que nombran sucesos: 1146 en verde, 36 archivos.
- La corrida completa con cobertura (`pnpm verificar` entero) queda para el CI: el equipo es compartido.
- En rojo antes del código: 64 de los 83 tests de `planSinTextos.test.ts`, con uno por cada campo en la auditoría, en su evento, en la tabla reservada y en la exportación. Los de las descripciones, el punto de entrada del worker y los dos asserts repuestos se vieron en rojo deshaciendo cada cambio.
- Sin Playwright: no se tocó ninguna pantalla.

**Revisión:** la primera la hizo el mismo agente. Después la miraron dos revisores en contexto limpio, de código y de seguridad: dos textos de la API desactualizados, que se corrigieron (la descripción de la exportación general y el 422 del pedido de una autoridad).

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** en el plan de respuesta, la exportación general sin el rol de datos reservados tapa ahora el motivo y el responsable de cada versión, las constancias de coordinaciones y capacitaciones, los cambios significativos, el instructor, el teléfono y el canal alternativo de los contactos, y de los simulacros los resultados, los nombres y las acciones. La auditoría de esos registros ya no copia ningún texto de esos, y lo que decía antes de una edición va a la tabla reservada. Ocho clases de eventos dejaron de llevar textos escritos a mano y pasaron a la versión 2. Cambiaron asserts en siete archivos de tests. `src/http/planDeRespuesta.test.ts` exigía el motivo en el evento de la versión y ahora exige que no esté. `src/http/investigacion.test.ts` exigía la autoridad en el evento de la medida y ahora exige que no esté. `src/dominio/exportacion.test.ts`, `src/dominio/textosEnLaAuditoria.test.ts` y `src/http/expedienteReservado.test.ts` exigían las columnas reservadas de antes y ahora exigen también las del plan; el último aceptaba columnas «por decidir» y ya no. `src/http/auditoriaSinTextos.test.ts` buscaba la autoridad solo en la auditoría y ahora también en los eventos. `src/worker.test.ts` aceptaba cualquier constante en mayúsculas y ahora exige la lista exacta.
- **Por qué es sensible:** esos textos pueden nombrar a una persona o llevar su teléfono (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión.
- **Qué mirar:** sin el rol de datos reservados, la exportación general sigue sacando completos el nombre de cada contacto de emergencia, la descripción y la base de cada recurso de auxilio, el contenido de las capacitaciones, el escenario de los simulacros y la constancia de la comunicación a la CNRT. ¿Está bien que salgan, sabiendo que alguien puede escribir ahí el nombre de una persona?
- **Si está mal:** para tapar uno más en la exportación se lo pasa de `COLUMNAS_PUBLICAS` a `TEXTOS_LIBRES` en `modulos/sucesos/src/dominio`, sin migración; una exportación ya entregada no se puede retirar. En la auditoría ya están tapados. Si un sistema externo necesitaba un dato que los eventos dejaron de llevar, lo puede leer por la API si tiene permiso: por el id que trae el evento, o en el listado si es un recurso de auxilio; los eventos ya emitidos no cambian. Lo guardado en la tabla reservada no se puede borrar, porque la base lo rechaza: hace falta una migración que lo permita.
