---
id: T1-532
titulo: Sucesos: prioridad alta: el fundamento del descarte de un hecho relevante va a una tabla reservada
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-473, T1-501]
requisitos: [REQ-SUC-006]
requiere_humano: true
---

## Objetivo

El fundamento con que se descarta un hecho relevante queda escrito en claro en la auditoría, que no se puede corregir y sale entera en la exportación final. Puede nombrar a una persona. Lorenzo aprobó el 2026-12-28 que se guarde en una tabla protegida y que la auditoría solo lo mencione. **Tiene que estar antes de cargar datos reales de sucesos.**

## Criterio de aceptación

- En `plan/requisitos/SUC.md`, el criterio de aceptación de REQ-SUC-006 cambia «descartarlo exige un fundamento que queda en la auditoría» por «descartarlo exige un fundamento que queda guardado sin poder cambiarse, y la auditoría lo referencia». Nada más del requisito cambia.
- El fundamento va a la tabla reservada del módulo, como los demás textos ([T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md)), con la columna de origen marcada `reservado`. La auditoría lleva el id y el evento no lo lleva.
- La tabla no admite cambios ni borrados con la credencial de la aplicación, con un test sobre la base.
- Quien hoy puede leer el fundamento lo sigue leyendo en la ficha y en el expediente, con los mismos permisos.
- La exportación final pedida sin los reservados no lleva el fundamento, tampoco por el suceso ni por el reloj, que hoy también lo guardan.
- Lo ya escrito en la auditoría no se toca. La migración vale con datos ya cargados.
- Tests con REQ-SUC-006 en el título, por ruta y atendidos con `crm_app`: el texto no está en la auditoría ni en el evento, y la referencia lleva al fundamento. Si un assert existente pide el texto en la auditoría, cambia porque cambió el requisito, y la nota dice qué exigía y qué exige.
- `modulos/sucesos/SPEC.md` al día en todos los lugares que dicen dónde queda el fundamento. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.1 y 24.3.3; Ley 25.326, arts. 4 y 10; REQ-SUC-006.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar. Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Cambia el texto de un requisito. Si `pr.mjs` la frena por eso, espera a Lorenzo.
- Aprobada por Lorenzo en la sesión de revisión, 2026-12-28.

### Por qué la integra una persona

- **La PR sale de su módulo por tres archivos de `apps/worker/src/exportacion`:** dos de tests y `exportacionCompleta.ts`, donde cambia solo un comentario. Sin los de tests CI no queda en verde: `textosDeSucesos.test.ts` exigía que el fundamento estuviera en la auditoría exportada sin los reservados, que es lo que esta tarea quita. `sucesosPorLaApi.test-utils.ts` cambia solo un comentario. El encabezado de `exportacionCompleta.ts` decía que la auditoría lleva este fundamento en claro; ahora dice que eso vale solo para los descartes anteriores. Ningún otro archivo de `apps/` cambió.
- Cambia el texto de REQ-SUC-006 en `plan/requisitos/SUC.md`, como lo aprobó Lorenzo el 2026-12-28, y nada más del requisito.

### Qué se hizo

- Migración `0037-fundamento-del-descarte.sql`: suma el tipo `fundamento_de_descarte` a `textos_de_la_auditoria` y marca `reservado` las dos columnas donde el fundamento ya estaba, `sucesos.descarte_de_hecho_relevante` y `relojes_del_suceso.fundamento_del_descarte`. No cambia ninguna fila; con test sobre una base con un descarte, textos y huellas ya cargados.
- El descarte guarda el fundamento en esa tabla con `auditarDescarte`. En la auditoría, `despues.fundamento` es «[reservado]» y `despues.textosGuardados` lleva el id.
- La auditoría lleva además, en `despues.huellasGuardadas`, el compromiso con sal de la huella del fundamento, con el mecanismo de T1-501. Prueba que el texto guardado es el que se escribió. La sal y la huella están en la tabla reservada.
- En la fila de la tabla, el tipo, el recurso y el campo salen en las exportaciones sin los reservados; el texto, no.

### Dónde está el fundamento y quién lo ve

| Lugar | Antes | Ahora |
| --- | --- | --- |
| Auditoría | En claro | «[reservado]», el id de la fila y un compromiso con sal |
| Evento `sucesos.hecho-relevante-descartado` | No lo llevaba | Igual: sigue en la versión 1 |
| Suceso y reloj | Guardado | Igual, con la columna marcada `reservado` |
| Ficha del suceso y pantallas | No lo mostraban | Igual. La respuesta del descarte se lo devuelve a quien lo escribió |
| Expediente con `incluirReservados` | En el suceso y en el reloj | Igual, y además en la fila que nombra la auditoría |
| Expediente sin `incluirReservados` y exportación general sin el rol | Columna con «[reservado]» | La columna no sale y figura en `manifiesto.excluidos` |
| Exportación general con el rol `datos_reservados` | **Completo** | **No sale**, como `textos_de_la_auditoria.texto` |
| Exportación final sin los reservados | En la auditoría | En ningún archivo |
| Exportación final con los reservados | Completo | Completo |

- Que deje de salir en la exportación general con el rol es consecuencia de marcar la columna de origen, como pide el criterio: esa exportación nunca lleva lo que marca una migración. Quien tiene el rol lo lee en el expediente. **Lo aceptó la sesión de revisión, por delegación, el 2026-12-28 («Interpretación: validar con el asesor»):** lo que se entrega a la autoridad sin omisiones es el expediente del suceso (contrato 7.6.4.2; técnico 8.4.2), donde sale completo y quedan guardados la autoridad y el motivo; la exportación final con los reservados también lo lleva (técnico 9.2.6), así que no se pierde (contrato 24.3.3); y la general lo dice en `excluidos`. Es el criterio que ya rige para `textos_de_la_auditoria.texto`.
- Ningún otro módulo consume `sucesos.hecho-relevante-descartado` ni lee el fundamento: se buscó en `modulos/`, `apps/` y `plataforma/`. Por eso no cambia la versión del evento.

### Asserts existentes que cambiaron

| Test | Exigía | Exige ahora |
| --- | --- | --- |
| `src/http/avisos.test.ts`, descartar exige fundamento | El fundamento en `despues` de la auditoría | «[reservado]» en `despues`, el texto exacto en la fila que nombra, y que no esté en la auditoría |
| `src/http/exportacionReservasYLimites.test.ts`, general sin el rol | La columna del suceso con «[reservado]» | Que la columna no salga y figure en `excluidos` |
| El mismo, general con el rol | El fundamento completo | Que ni la columna ni el texto salgan, y que figure en `excluidos` |
| `src/http/expedienteReservado.test.ts` | `textos_de_la_auditoria.texto` como única columna marcada en la migración | Las dos del fundamento también: sin los reservados no salen, con `incluirReservados` sí, y en la general con el rol, no |
| `src/dominio/textosEnLaAuditoria.test.ts` | — | Solo cambia el motivo escrito de las dos columnas |
| `apps/worker/src/exportacion/textosDeSucesos.test.ts`, cada texto sin los reservados | El fundamento en `auditoria/registro.csv`, como única excepción | Que no esté en ningún archivo, como los demás. Un test nuevo sigue la referencia hasta el texto y comprueba el compromiso |
| El mismo, la cadena deja de verificar si se altera | Que tapar el fundamento en la auditoría rompa la cadena | Que la rompa tapar el compromiso del descarte: el fundamento ya no está |

### Sin cubrir

- Los descartes anteriores siguen con el fundamento en claro en la auditoría, que es inalterable, y no tienen fila en la tabla. Hoy son datos de prueba.

### Verificación

- Los tests nuevos se vieron en rojo antes del código: 8 de los 9 de `src/http/fundamentoDelDescarte.test.ts` y `src/db/migracion0037.test.ts`. El otro fija que la migración no cambia ninguna fila.
- Con la base y S3 reales y `--maxWorkers=2`: `modulos/sucesos`, `apps/worker` y `apps/api`, 173 archivos y 2794 tests en verde. `pnpm lint`, tipos, `pnpm limites` y `pnpm trazabilidad`, en verde.
- `apps/datos-de-prueba`, que descarta hechos relevantes por la API: fallan 8 tests de `cargar.test.ts` («no escribe nada… ni el bucket»), con el almacén local compartido. Sobre `origin/desarrollo` sin este cambio, en la misma máquina, fallan los mismos 8; los demás pasan. Lo confirma CI.
- La corrida completa de `pnpm verificar`, con cobertura, queda para CI. Sin pantallas tocadas, no se corrió Playwright.

La revisaron dos revisores independientes sobre 335adeca, sin hallazgos críticos, altos ni medios. Lo que cambió después es el comentario de `exportacionCompleta.ts` y esta nota.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando alguien descarta un hecho relevante, el fundamento que escribe ya no se copia en la auditoría. Se guarda en la tabla reservada del módulo de sucesos, que no se puede cambiar ni borrar, y la auditoría lleva el id de esa fila y un código que permite comprobar que el texto no cambió. Cambió el texto de REQ-SUC-006, como lo aprobó Lorenzo. Cambiaron asserts en cuatro archivos de tests. `avisos.test.ts` exigía el fundamento en la auditoría y ahora lo exige en la tabla. `exportacionReservasYLimites.test.ts` y `expedienteReservado.test.ts` exigían que la exportación general lo llevara para quien tiene el rol de datos reservados, y ahora exigen que no salga. `apps/worker/src/exportacion/textosDeSucesos.test.ts` lo exigía en la auditoría de la exportación final sin los reservados, y ahora exige que no esté en ningún archivo.
- **Por qué es sensible:** el fundamento puede nombrar a una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, también cuando se pide sin los datos reservados. Además es la razón por la que no se informó un hecho al Concedente y a la CNRT (contrato 24.3.1), así que no se puede perder.
- **Qué mirar:** quien tiene el rol de datos reservados ya no ve el fundamento en la exportación general del módulo; lo ve en el expediente de cada suceso, pedido con los reservados, con la autoridad y el motivo. ¿Alcanza así, o tiene que salir también en la general?
- **Si está mal:** para que vuelva a salir en la exportación general hace falta una migración que quite la marca `reservado` de las dos columnas; las listas del módulo lo siguen tapando para quien no tiene el rol, y no se toca nada de lo guardado. Lo guardado en la tabla no se puede borrar ni corregir: si una persona pide suprimir su nombre de ahí, hace falta una migración que lo permita. Los descartes anteriores a este cambio siguen con el fundamento en claro en la auditoría, y eso no se puede sacar.
