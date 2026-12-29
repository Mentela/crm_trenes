---
id: T1-567
titulo: Sucesos: prioridad alta: la auditoría no lleva en claro el tren, el origen ni el clima
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-496]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

El tren, la locomotora, el origen, el destino, el clima y los vagones de un suceso se escriben a mano y pueden nombrar a una persona. Desde [T1-496](T1-496-sucesos-prioridad-alta-el-expediente-dice-que-cambio-desde-que-se-informo-el-suceso.md) el valor anterior y el nuevo van a columnas reservadas, pero la auditoría sigue llevando los dos en claro, no se puede corregir y sale entera en la exportación final. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Los seis campos (`tren`, `locomotora`, `origen`, `destino`, `clima` y `magnitud.vagones`) se suman a lo que sucesos reserva en la auditoría (`RESERVADOS_EN_LA_AUDITORIA.suceso`, `textosEnLaAuditoria.ts`).
- El registro de un cambio dice qué campo cambió y el id de su fila en `cambios_del_suceso`, donde están los dos valores.
- En el alta queda «[reservado]». El valor vigente está en el suceso y el anterior aparece con la primera corrección: un test lo muestra.
- Se revisan los eventos y el outbox por los mismos seis campos. La nota dice cuáles los llevan, a quién llegan y qué se hizo.
- Test que busca cada valor en la auditoría entera, después del alta y de cada caso de uso que escribe el suceso.
- Los asserts existentes no se aflojan. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #572, 2026-12-28, por delegación.

### Qué se hizo (2026-12-29)

- Los seis campos están en `RESERVADOS_EN_LA_AUDITORIA.suceso`. El alta y cada registro del suceso los llevan como «[reservado]». El nulo queda nulo y una lista sin vagones, vacía.
- `registrarCambiosDelSuceso` devuelve, por suceso, el campo y el id de las filas que agregó para esos seis. `auditarCambio` los pone en `despues.cambiosGuardados: [{ campo, id }]`, en la misma transacción. Con el id se llega a los dos valores.
- **Un solo lugar por valor.** El vigente está en el suceso. El anterior y el nuevo de cada corrección, en su fila de `cambios_del_suceso`; no se copian a `textos_de_la_auditoria`. El detalle de la magnitud sigue yendo a esa tabla.
- Si un valor pisado no tuviera su fila, `auditarCambio` falla con un mensaje sin el valor y se deshace todo: no se pierde sin aviso. Si no cambió ninguno de los seis, el registro no lleva `cambiosGuardados`. Un tipo obliga a pasar las filas a todo el que audita un suceso con `auditarCambio`.
- **Además, el `tren` del vínculo con un convenio de pasajeros**: es otro dato, en otra tabla, pero se escribe a mano igual y su alta lo auditaba en claro. Ahora va como «[reservado]». El valor está en `vinculos_con_convenio`, que no se edita.
- Sin migración: alcanza con `cambios_del_suceso` (0039). `SPEC.md` al día, con la consulta que reconstruye cada valor.

### Quién escribe o audita el suceso

| Caso de uso | Qué auditaba | Qué queda |
| --- | --- | --- |
| Alta (`POST /sucesos`; no hay carga por importación) | El suceso entero | Los seis, «[reservado]» |
| `PATCH /sucesos/:id` (completar el aviso, corregir, reclasificar) | El suceso entero, antes y después | «[reservado]» en los dos y el id de cada fila |
| `POST /sucesos/:id/informar` | Igual | «[reservado]»; no cambia ninguno de los seis |
| Corrección de ubicaciones (T1-442) | Igual | Lo mismo |
| Descarte del hecho relevante, inicio de los trabajos, normalización y cierre | Solo sus propios campos | Sin cambios: nunca llevaron los seis |
| Vínculo con un convenio | El tren del vínculo | «[reservado]» |
| Comunicaciones | Su texto lleva el tren, y ya estaba reservado | Sin cambios |
| Daños, expediente, investigación, medidas, evidencias, órdenes de paso, arrollamientos | Registros propios, sin los seis | Sin cambios |

### Eventos y outbox

| Evento | ¿Lleva alguno de los seis? | A quién llega | Qué se hizo |
| --- | --- | --- | --- |
| `sucesos.suceso-registrado` y `sucesos.suceso-actualizado` | No. El segundo dice en `cambios` qué campo cambió, y `datosFaltantes`, cuál falta, sin valores | Ambiente (`ambiente.incidentes-desde-sucesos`) | Nada |
| `sucesos.convenio-de-pasajeros-vinculado` | No los del suceso. Lleva `tren`, el del vínculo | A nadie: ningún módulo ni app se suscribe, y no sale a un sistema externo (T1-551) | `tren` va marcado como reservado |
| `sucesos.cruce-irregular-cerrado` | No | Red ferroviaria | Nada |
| Los demás de sucesos | No | Internos, salvo el envío registrado a la CNRT | Nada |

**El `tren` del vínculo sigue en el outbox, marcado como reservado** (`RESERVADOS_DE_SUCESOS`), como el conductor de un arrollamiento: la exportación completa sin los reservados lo tapa ahí. Lo pidió la revisión de la PR #592. El contenido del evento y su versión no cambian. El valor vigente sigue saliendo en `vinculos_con_convenio`, como el de los seis en `sucesos`. Los eventos guardados antes no llevan la marca: son datos de prueba.

### Quién leía esos valores de la auditoría

Nadie. El expediente y la exportación general no llevan la auditoría y sacan los valores del suceso y de `cambios_del_suceso`. El tablero y las pantallas leen el suceso. La exportación completa lleva `auditoria/registro.csv` entero: ahora sin esos valores. Sin los reservados, el vigente sale en `sucesos` y los de cada cambio no salen; con ellos, sí. El módulo no escribe en el log ninguno de los seis.

### Límites

- **Los registros de auditoría de antes de esta tarea siguen con los valores en claro** y no se pueden cambiar. Lo mismo los del vínculo. Hoy solo hay datos de prueba; una base con ellos no se puede usar para cargar datos reales.
- El valor vigente sigue saliendo completo en las exportaciones, también sin los reservados. Es lo decidido en T1-496.
- Lo guardado en `cambios_del_suceso` tampoco se borra ni se cambia. Suprimir un nombre de ahí pide una migración; de la auditoría no se podía.
- Las filas de más que trata T1-574 no son de estos campos. Un cambio que no cambia ninguno de los seis no nombra ninguna fila.

### Asserts que cambiaron

| Test | Exigía | Exige ahora |
| --- | --- | --- |
| `src/dominio/textosEnLaAuditoria.test.ts`, «en un cambio, `antes` y `despues` no llevan ningún texto…» | Los vagones en claro en `antes` (`[1]`) y en `despues` (`[1, 2]`), y dos valores pisados | «[reservado]» en los dos, y los vagones anteriores como un tercer valor pisado, con su ruta |
| `src/contratos.test.ts`, «los únicos datos reservados son los que SPEC.md declara» | Solo `conductor` | También `tren`, en la lista cerrada y en `SPEC.md` |

Ningún otro. En `src/http/cambiosDesdeInformado.test.ts` los tests de la corrección de ubicaciones y del cierre suman la búsqueda de los valores, y se corrigió un comentario.

### Verificación

- Tests nuevos por ruta, con `crm_app`, en `cambiosDesdeInformado.test.ts`, que ya tenía la base armada: agregan menos de un segundo. Buscan cada valor y su huella en la auditoría y en el outbox enteros después del alta, de ediciones de uno y de varios campos, de informar, de la corrección de ubicaciones, del descarte, los trabajos, la normalización y el cierre. En rojo antes del código: siete de los 25 del archivo.
- Con Node 24, la base y el almacén reales: lint, tipos, límites y trazabilidad en verde. Vitest: `modulos/sucesos` (132 archivos, 2265 tests) en verde; `apps/api`, `apps/worker` y `apps/datos-de-prueba`, 2060 en verde y 8 en rojo, todos de `apps/datos-de-prueba/src/cargar.test.ts`: son los que anotó T1-496, que esperan que su bucket no exista en el MinIO compartido de esta máquina.
- La corrida completa con cobertura y Playwright quedan para el CI. Sin pantallas tocadas. La revisión la hizo el mismo agente sobre el diff: no es independiente.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** el tren, la locomotora, el origen, el destino, el clima y los vagones de un suceso ya no quedan escritos en la auditoría. En su lugar dice «[reservado]». Cuando alguien corrige uno, la auditoría dice qué dato cambió y el número de la fila de la lista de cambios donde están lo que decía y lo que dice. Lo mismo con el tren que se escribe al vincular el suceso con un convenio de pasajeros, que queda en el vínculo. El aviso interno de que un suceso se vinculó con un convenio lleva ese tren marcado como reservado, y la exportación final sin los reservados lo tapa ahí. Cambiaron dos asserts. En `modulos/sucesos/src/dominio/textosEnLaAuditoria.test.ts` se exigían los vagones a la vista en la auditoría y ahora se exige que estén reservados y que lo anterior se guarde. En `modulos/sucesos/src/contratos.test.ts` la lista de datos reservados de los avisos suma ese tren.
- **Por qué es sensible:** esos datos se escriben a mano y pueden nombrar a una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, aunque se pida sin los datos reservados.
- **Qué mirar:** el dato vigente de cada uno sigue saliendo completo en las exportaciones, también sin los reservados: los del suceso, en su tabla, y el tren del convenio, en la del vínculo. ¿Está bien dejarlo así?
- **Si está mal:** lo que se audite desde ahora con «[reservado]» no se puede completar después en la auditoría, pero el valor no se pierde: está en el suceso, en la lista de cambios o en el vínculo. Volver a mostrarlo para adelante es sacar el campo de una lista del código, sin migración. Lo auditado antes de este cambio quedó con los valores a la vista y no se corrige: son datos de prueba, y los datos reales tienen que ir en una base nueva.
