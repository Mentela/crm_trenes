---
id: T1-473
titulo: Sucesos: prioridad alta: el valor anterior de un texto va a una tabla reservada
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-471]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

[T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md) deja en claro en la auditoría los textos que no están en ninguna otra parte: el valor anterior cuando alguien edita, y la autoridad y el motivo de un pedido de expediente o de una lectura de datos reservados. Pueden nombrar a una persona, y la auditoría no se puede corregir y sale entera en la exportación final. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Al editar un texto reservado, su valor anterior se guarda en una tabla del módulo, en la misma transacción que el cambio y la auditoría. La auditoría lleva el id de esa fila y qué dato cambió, sin el valor ni su huella.
- Cubre `otros_datos`, el detalle de la magnitud y los fundamentos de «no aplica» del suceso; las causas, las conclusiones y el fundamento de un informe sin firmar; el nombre de una persona del padrón; y el legajo de un asistente que se quita de una capacitación.
- Cubre también el motivo de un pedido de expediente y el de una lectura de datos reservados. La autoridad que pide queda en claro solo si se guarda como organismo; el nombre de quien la representa, no.
- El fundamento con que se descarta un hecho relevante se guarda también en esa tabla. La auditoría lleva quién lo descartó, cuándo y el id de la fila, sin el texto. **Solo si REQ-SUC-006 ya se cambió** (hoy dice que «queda en la auditoría»); si no, sigue como está. La PR lista los asserts que cambian.
- `@crm/sucesos` expone las listas de textos libres y de huellas reservadas por un punto de entrada que el worker pueda importar, sin exponer otra cosa.
- La tabla es inalterable, no se borra, se conserva lo mismo que el dato de origen y sus textos van marcados `reservado` en la migración. La lee solo quien hoy puede ver ese dato, y entra en `COLUMNAS_RESERVADAS` y en los filtros de la exportación.
- Con el id se reconstruye el antes y el después de cada edición. Con test, también para dos ediciones seguidas.
- Un test recorre esas ediciones por la API y comprueba que ningún valor aparece en la auditoría ni en el outbox. Los asserts que hoy exigen el valor en `antes` pasan a exigirlo en la tabla, y la PR los nombra. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; contrato 24.3.3; técnico 9.2.6; REQ-SUC-016.

## Notas

- **Sensible, prioridad alta:** datos personales en un registro que no se puede corregir.
- Decidida por la sesión de revisión en la PR #480, 2026-12-25.
- El fundamento del descarte lo decidió la sesión de revisión, por delegación, en la PR #484. Cambiar el texto de REQ-SUC-006 lo aprueba Lorenzo: `pr.mjs` lo frena. Propuesto: «descartarlo exige un fundamento que queda guardado sin poder cambiarse, y la auditoría lo referencia».

### Hecho

- Tabla `sucesos.textos_de_la_auditoria` (migración `0033-textos-de-la-auditoria.sql`), con una fila por texto. `tipo` es `valor_anterior` (lo que pisó una edición) o `acceso` (la autoridad y el motivo de un pedido de expediente, y el motivo de una lectura). La auditoría lleva `textosGuardados: [{ campo, id }]` en `antes` (ediciones) o en `despues` (accesos), y «[reservado]» en el lugar de cada texto.
- La escriben `auditarCambio` y `auditarAcceso` de `src/aplicacion/textosDeLaAuditoria.ts`, en la transacción del caso de uso: el cambio, la fila y al final la auditoría.
- **Conservación:** la fila toma `conservar_hasta` de la fila de origen en ese momento. Si después alguien extiende la del origen, la de sus textos no se extiende sola; hoy ningún caso de uso extiende esa fecha.
- **Sin ruta nueva:** ninguna ruta de consulta muestra la tabla; solo la leen las exportaciones (punto siguiente). El antes y el después se reconstruyen con la consulta de `SPEC.md` («Textos que la auditoría no copia»). El test lo hace con dos ediciones seguidas del suceso y del informe y compara cada estado con lo que devolvía la API en ese momento.
- **Quién la lee:** el valor anterior de un texto del suceso sale en el expediente con `incluirReservados` (rol `datos_reservados`, autoridad y motivo). Sin eso, y en la exportación general aunque se tenga el rol, la columna no sale. Las filas `acceso` no salen en ninguna de las dos. La exportación final del worker lleva la tabla entera solo cuando se pide con los reservados.
- **Candados:** la fila toma el suceso por su clave foránea. El cierre bloquea el suceso y después el informe; la edición y la firma del informe bloqueaban solo el informe, y con la fila nueva las dos podían trabarse. Ahora toman primero el suceso (`informeParaEscribir`). El test falla con `deadlock detected` si se vuelve al orden anterior.
- **Punto de entrada del worker:** `@crm/sucesos/worker` expone `TEXTOS_LIBRES` y `HUELLAS_DE_TEXTOS_RESERVADOS`, y ningún otro dato del dominio (`src/worker.test.ts`). Lo usa T1-469; acá no se tocó el worker.
- **Autoridad:** va a la tabla, no queda en claro. En el código es un texto libre de hasta 200 caracteres, sin catálogo de organismos, y puede llevar el nombre de quien la representa. Para que quede en claro hace falta elegir el organismo de una lista: es otra tarea, si se quiere.

### Inventario: dónde la auditoría o el outbox llevaban un texto en claro

| Texto | Dónde estaba | Qué pasa ahora |
| --- | --- | --- |
| `otros_datos`, detalle de la magnitud y fundamentos de «no aplica» del suceso | `antes` de editar e informar | A la tabla |
| Causas, conclusiones, fundamento y cronograma del informe | `antes` de editar | A la tabla |
| Textos de una medida | `antes` de cumplir y verificar | Hoy ninguna de las dos pisa un texto; si pasara, a la tabla |
| Nombre y legajo del padrón | `antes` de editar | A la tabla |
| Legajo de un asistente que se quita | `antes` de editar la capacitación | A la tabla |
| Autoridad y motivo de un pedido de expediente, también del rechazado por una evidencia alterada | `despues` | A la tabla |
| Motivo de una lectura de datos reservados | `despues` | A la tabla |
| Fundamento del descarte del hecho relevante | `despues` del descarte | Sigue en claro: REQ-SUC-006 todavía dice «queda en la auditoría» |
| Plan de respuesta: versiones, coordinaciones, cambios significativos, contactos, recursos, simulacros, y el contenido, el instructor y la constancia de las capacitaciones | Auditoría y sus eventos | Sigue en claro: T1-456 |
| Autoridad de una medida de «otra autoridad» | Evento `sucesos.medida-registrada` | Sigue en claro: T1-456 |
| Legajo del conductor | Evento `sucesos.arrollamiento-registrado` | Sigue: T1-480 |
| Huellas de los archivos entregados | Auditoría de las exportaciones | Siguen: T1-469 |

### Para T1-456

- Un registro nuevo se suma a `RESERVADOS_EN_LA_AUDITORIA` y se audita con `auditarCambio(trx, { actor, accion, recurso, de, origen: { tabla, id }, dueno: { empresaId, linea, ramal }, antes, despues })` después de escribir el cambio. No hace falta otra migración para la tabla: ya admite filas por empresa, línea y ramal, y la exportación las filtra por ese alcance.
- Las capacitaciones ya usan `auditarCambio`: alcanza con sumar `contenido`, `instructor` y `constancia` a la lista del registro.
- Si el texto está en una lista, su elemento necesita algo que lo identifique en `IDENTIDAD_EN_LA_LISTA`.

### Sin cumplir o sin probar

- El fundamento del descarte no se movió, como pide el criterio: REQ-SUC-006 no cambió.
- Lo auditado antes de la 0033 no se corrige: es inalterable, y hoy son datos de prueba.
- Las descripciones de la API y las pantallas dicen que el motivo «queda en la auditoría». Ahora queda guardado y la auditoría lo referencia. No se tocaron.
- `pnpm verificar` entero, con cobertura, queda para el CI. Sin pantallas tocadas, no se corrió Playwright.

### A la vista, de antes

- `registrarMedida` con origen «investigación» bloquea el informe y después toma el suceso por la clave foránea de la medida; el cierre lo hace al revés. Leído en el código, no reproducido: los dos a la vez se podrían trabar y uno respondería 500. Va en otra tarea.
- Corregir el nombre o el legajo del conductor o del jefe de tren pisa la fila de `personas_del_suceso` (`guardarPersona`), y el valor anterior no queda en ninguna parte. Va en otra tarea si se quiere conservar.

### Asserts existentes que cambiaron

Casi ninguno exige menos. La excepción es `src/http/auditoriaSinTextos.test.ts`, que perdió dos asserts directos sobre `despues`: los asistentes de una capacitación y los textos del informe. Quedan cubiertos de forma indirecta y los repone T1-456. En los demás, el valor que pedían en la auditoría ahora lo piden en la tabla, por el id que lleva la auditoría, y además piden que en la auditoría no esté.

- `src/dominio/textosEnLaAuditoria.test.ts` (doce casos): exigían el valor pisado en claro en `antes`. Ahora exigen «[reservado]» en `antes` y el valor exacto, con su ruta, en `pisados`.
- `src/http/auditoriaSinTextos.test.ts`, textos que una edición pisa: exigía «Lo vio Ana Pisada» y la causa «Falló Eva Pisada» en `antes`. Lo reemplazan dos tests, uno del suceso y otro del informe, que exigen cada valor en la tabla, reconstruyen dos ediciones y exigen que ninguno esté en la auditoría ni en el outbox.
- El mismo archivo, padrón y capacitaciones: exigía el nombre y el legajo pisados en `antes`. Ahora, en la tabla.
- `src/http/datosReservados.test.ts` (dos tests): exigían el motivo en la auditoría. Ahora exigen «[reservado]», el id y el motivo completo en la tabla.
- `src/http/exportacion.test.ts` (dos tests) y `src/http/exportacionReservasYLimites.test.ts` (uno): exigían la autoridad y el motivo en la auditoría. Ahora, lo mismo que el anterior.
- `src/http/expedienteReservado.test.ts`: dos tests exigían la autoridad y el motivo en la auditoría; ahora, en la tabla. Además suma la columna nueva: sin los reservados se exige que no salga, ni como «[reservado]»; con el rol en la exportación general, que tampoco salga y que figure en `manifiesto.excluidos`; y en la lista de columnas que existen, que sea la única que falta sin los reservados y que con ellos esté.
- `src/dominio/exportacion.test.ts`: la lista exacta de textos libres suma `textos_de_la_auditoria.texto`.

### Verificación

Con la base real, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad`, y Vitest sobre `modulos/sucesos` (111 archivos, 1530 tests), `apps/datos-de-prueba` (9, 858), `apps/api` con `modulos/exportacion` y `apps/web/src/onceDatosDePrueba.test.ts` (38, 560) y `apps/worker` (20, 204).

**Revisión:** la sesión no tenía herramienta de subagentes. La revisión de código y de seguridad la hizo el mismo agente sobre el diff, así que no es independiente.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando alguien edita un texto reservado de un suceso, de un informe de investigación, del padrón o de los asistentes de una capacitación, lo que decía antes se guarda en una tabla nueva del módulo de sucesos. La auditoría dice qué dato cambió y el id de esa fila, sin el texto. Lo mismo pasa con la autoridad y el motivo de un pedido de expediente, y con el motivo de una lectura de datos reservados. La tabla no se puede borrar ni cambiar. Cambiaron asserts en siete archivos de tests. `src/dominio/textosEnLaAuditoria.test.ts` y `src/http/auditoriaSinTextos.test.ts` exigían el valor anterior en la auditoría y ahora lo exigen en la tabla. `src/http/datosReservados.test.ts`, `src/http/exportacion.test.ts`, `src/http/exportacionReservasYLimites.test.ts` y `src/http/expedienteReservado.test.ts` exigían ahí el motivo, y los tres últimos también la autoridad; ahora los exigen en la tabla. El último y `src/dominio/exportacion.test.ts` suman la columna nueva a las reservadas.
- **Por qué es sensible:** esos textos pueden nombrar a una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, también cuando se pide sin los datos reservados. Ahora el texto está en una sola columna, que esa exportación deja afuera si se pide sin los reservados. Las filas salen igual, sin el texto: dicen qué dato cambió o qué acceso hubo, en qué suceso, cuándo y con qué usuario, que ya está en la auditoría.
- **Qué mirar:** el expediente que se entrega a una autoridad con los datos reservados incluye también lo que cada texto del suceso decía antes de cada edición, no solo la versión vigente. En cambio, no incluye quién pidió antes ese expediente ni quién leyó sus datos reservados, ni para qué: eso se consulta en la base o en la exportación final con los reservados. ¿Está bien que la autoridad reciba las versiones anteriores y no reciba la lista de accesos?
- **Si está mal:** qué filas salen en el expediente se cambia en el filtro `textosDeLaAuditoria` de `modulos/sucesos/src/aplicacion/exportacion.ts`, sin migración y sin tocar lo guardado; un expediente ya entregado no se puede retirar. Lo guardado en la tabla no se puede borrar ni corregir, porque la base lo rechaza: si una persona pide suprimir su nombre de ahí, hace falta una migración que lo permita.
