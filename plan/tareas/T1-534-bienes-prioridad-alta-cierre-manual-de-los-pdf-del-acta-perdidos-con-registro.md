---
id: T1-534
titulo: Bienes: prioridad alta: cierre manual de los PDF del acta perdidos, con registro
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-423]
requisitos: [REQ-BIE-005, REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Un PDF del acta o de una comunicación que quedó `pendiente` y falta en el almacén no tiene salida si también se perdió el asentado que sirve de control: la conciliación falla cada hora. T1-423 lo resolvió para las fotos; para los PDF no hay cierre manual. **Es condición de la primera toma de posesión** (contrato 5.4.2).

## Criterio de aceptación

- Una intención de PDF del acta o de una comunicación que sigue `pendiente` se cierra a mano: la pide una persona, con motivo, y la confirma otra. Quien pidió recibe 403, y también lo impide la base.
- El almacén se comprueba como en T1-423, con los PDF asentados: el más cercano o, si se perdió, el siguiente sano de cada lado. El más reciente no se saltea. Con el almacén equivocado no se cierra nada, con test contra dos buckets.
- El pedido dice qué asentado se salteó, sin datos de otra empresa, y al confirmar no se saltea ninguno que el pedido no diga. El asentado que se perdió queda registrado para que alguien lo investigue, sin cambiar de estado.
- La nota decide, con su fundamento, qué pasa con un PDF que está en el almacén pero es huérfano y tiene el control perdido: hoy tampoco sale de `pendiente`. Tiene que poder salir.
- Al cerrar la pendiente, la conciliación siguiente termina bien si no queda otra trabada.
- El motivo y todo texto que pueda nombrar a una persona van a la tabla reservada, no a la auditoría ni a los eventos (T1-499).
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-BIE-005 y REQ-BIE-006.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Es la segunda parte de T1-423, que ya preveía partirse en fotos y PDF (PR #546, 2026-12-28).
- **Plan y hecho (2026-12-28):** ocho rutas en `/bienes/pdfs-sin-conciliar`, `/bienes/pdfs-asentados-perdidos` y `/bienes/cierres-de-pdf`; caso de uso en `aplicacion/cierreDePdf.ts`, reglas en `dominio/cierreDePdf.ts`, tres tablas en la migración `0023`, que solo agrega. Un pedido es de **un** PDF: hay pocos, cada uno es otro documento y quien confirma tiene que mirar ese.
- **Qué se reusa:** la comprobación del almacén (`comprobarParaElCierre`) es la de las fotos, ahora con el origen y los textos como parámetros; qué es cada PDF lo decide la misma función que en la conciliación (`decidir`, sacada de `conciliarUna` sin cambiar lo que hace); la espera de los candados y el 503 están en `cierreManual.ts`. Los tests de las fotos y de la conciliación pasan sin tocarlos.

### Decisión: el PDF que está en el almacén, es huérfano y tiene el control perdido

**Sale con la misma vía: una persona lo pide, otra lo confirma, y queda en el estado que dice lo que se encontró**, el mismo que le daría la conciliación si pudiera marcarlo: `huerfana`; `huella-distinta` si el contenido no es el registrado; `borrada-con-retencion` si lo tapa una marca de borrado; `fallida` si no está. El pedido lo dice antes de confirmar (`quedaria`).

- **No se borra evidencia:** nada toca el archivo. La auditoría guarda la versión y la huella que se encontraron.
- **No se da por asentado lo que no corresponde al acta:** `asentada` no es una salida posible, tampoco en la base. Si un acta o una comunicación lo nombra con esa versión, la ruta responde 422 `pdf-bien-guardado` y no lo cierra.
- **Nunca es automático:** la conciliación sigue sin marcar una trabada.
- **Con qué se comprueba el almacén, y es la diferencia con T1-423:** si en la clave del PDF está el contenido que se registró, con el SHA-256 recalculado, no se exige un asentado sano de cada lado; alcanza con que esté bien el más reciente. La comprobación con vecinos existe porque un archivo que falta no prueba nada del almacén; uno que está, con su huella, prueba que ese es el suyo. Exigir los dos lados dejaba sin salida justo el caso de la primera toma de posesión: la subida del acta se corta, se carga otra vez y no hay ningún asentado anterior. Si falta, o lo que hay es otra cosa, se exigen los dos lados como en las fotos. El tope de perdidos seguidos es de 10 por cada lado, no en total: con 11 del mismo lado no se cierra, esté o no el PDF; 10 de uno y 10 del otro no lo superan.
- **Aceptado (sesión de revisión, 2026-12-28):** que se afloje ese control quedó aceptado como decisión de la sesión de revisión. «Interpretación: validar con el asesor».
  - Fundamento: el contenido, con su SHA-256 recalculado, prueba mejor cuál es el almacén que dos vecinos.
  - El asentado más reciente sigue siendo obligatorio, y uno con otra versión no se saltea.
  - Vale igual para una marca de borrado, una re-subida y otras versiones con la misma huella: quedan como lo que son y no como asentados.
  - El mismo criterio sirve para T1-536.
- **Sirve para T1-536 (fotos):** la regla no depende de que sea un PDF. `comprobarParaElCierre` ya recibe cuáles se encontraron con su contenido (`encontradas`); para las fotos hoy va vacío y nada cambia. A T1-536 le toca decidir en qué estado queda una foto huérfana, porque las fotos no tienen `huerfana`.

### Otras decisiones, por lo conservador

- Al confirmar tiene que ser lo mismo que al pedir: el hallazgo, la versión y la huella. Con el mismo hallazgo y otro archivo, 409.
- La auditoría y el evento de un asentado perdido no llevan el id del pedido ni el del PDF por el que se supo, porque pueden ser de otra empresa (contrato 7.2.10.2). Ese registro sí tiene como actor a quien pidió, igual que en las fotos; ninguna ruta lo muestra.
- La confirmación publica `bienes.cierre-de-pdf-confirmado` y no además `bienes.pdf-del-acta-conciliado`, que es de la conciliación. Hoy no lo consume nadie.

### Qué queda sin cubrir

- Un PDF que **falta** y cuyo control más cercano se perdió sigue sin salida si no hay un asentado sano antes y otro después. Es la regla de T1-423.
- Si el sistema usó otro almacén durante un tiempo y después volvió, dos personas pueden cerrar como perdido un PDF que está en ese otro. La ruta de confirmar pide buscarlo ahí con un solo salteado, y dice que ninguno salteado no lo descarta.
- Un PDF que queda `fallida` lo vuelve a mirar la conciliación durante 30 días desde que se registró, como a cualquier otra.
- Si un control tiene otra versión o el almacén da error por él, 503: no se sabe si se perdió.
- Leer el PDF al pedir y al confirmar tiene un plazo de 30 s, o 503. Si al PDF pedido le falta la retención, no se mira, igual que en la conciliación.
- La lista de asentados perdidos tiene los que se encontraron al cerrar otro: no los revisa a todos. Si el almacén no se pudo comprobar (503), el que faltó queda solo en el log.
- Probado contra MinIO, no contra AWS S3. No hay pantalla.

### Tests

- **Asserts que cambian en tests existentes:** cuatro, ninguno más débil.
  - `src/http/plugin.test.ts`: exigía la lista exacta de rutas; exige la misma más las ocho nuevas.
  - `src/db/migraciones.test.ts`, columnas de empresa y línea: exigía la lista exacta; exige la misma más las tres de las tablas nuevas.
  - `src/db/migraciones.test.ts`, la intención de un PDF: exigía que `truncate` de la tabla lo rechazara el trigger (42501); exige lo mismo con `truncate … cascade`. Desde que otras tablas la referencian, Postgres rechaza el que no lleva `cascade` antes de llegar al trigger; con `cascade` se sigue probando el trigger. Exige además el mensaje con el nombre de la tabla (`bienes.intenciones_de_pdf_del_acta no admite TRUNCATE`), porque con `cascade` el 42501 solo también lo daría el trigger de una de las tablas nuevas.
  - `src/db/textosDeLaAuditoria.test.ts`, columnas reservadas: exigía la lista exacta; exige la misma más los dos motivos.
- **Orden de los tests:** el código se escribió antes que los tests, así que no hubo rojo previo. Para compensarlo se quitaron 14 controles, de a uno, y cada uno hizo fallar al menos un test: que responda otra persona, que sea el concesionario, los dos usos de `encontradas`, el tope de perdidos con el PDF encontrado, el mismo hallazgo, los mismos controles, registrar el que aparece al confirmar, tapar los ids ajenos, no cerrar uno bien guardado, los motivos reservados, el orden de los perdidos, `porResponder` y la empresa en los listados.
- **Verificación, por separado y con dos procesos:** lint, tipos, límites y trazabilidad en verde; `modulos/bienes`, `apps/api` y `apps/worker` completos. La exportación final sin reservados no necesitó cambios fuera del módulo. La corrida completa con cobertura queda para el CI.
- **Revisión:** dos revisores independientes sobre b6262871, sin hallazgos críticos, altos ni medios. Uno bajo, corregido después: el título de un test decía que un asentado perdido queda registrado cuando el almacén no se pudo comprobar, y no queda; ahora lo dice bien y lo comprueba.
- **Pedido de la sesión de revisión sobre fc21d639 (2026-12-28):**
  - Dos cierres a la vez con un asentado perdido en común podían dar 500 (`deadlock detected`), porque se auditaba entre un insert y el siguiente. Ahora se insertan todos en orden de id y después se audita, como en las fotos. El test fuerza el cruce y falló antes del arreglo.
  - Seis tests más, de controles que se podían quitar sin que fallara nada: otro contenido y borrado con la huella registrada, los dos sin ninguno sano antes; justo 10 perdidos de un lado; y, al confirmar, otro hallazgo con la misma versión, que siga `pendiente` dentro de la transacción y la alerta de manipulación. Cada uno falla con su mutación.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** el PDF firmado del acta, o la constancia de una comunicación, cuya carga se cortó quedaba «pendiente» para siempre si también se había perdido el PDF con el que el sistema comprueba el almacén, y la tarea automática fallaba cada hora. Ahora una persona del concesionario pide cerrarlo, con motivo, y otra lo confirma. Queda como lo que es: perdido, huérfano (está guardado pero ningún acta lo nombra), con otro contenido o borrado. Nunca pasa a formar parte del acta y ningún archivo se borra. El pedido dice qué PDF bien guardado antes ahora falta, y ese queda en una lista para investigarlo; si es de otra empresa, no dice cuál.
  Cambiaron cuatro comprobaciones de tests que ya existían. En `modulos/bienes/src/http/plugin.test.ts` la lista exacta de rutas exigía las que había y ahora exige esas más ocho. En `modulos/bienes/src/db/migraciones.test.ts` la lista exacta de columnas de empresa y línea exigía las que había y ahora exige esas más tres; y el rechazo a vaciar la tabla de cargas de PDF se exigía sin arrastrar las tablas que dependen de ella y ahora se exige arrastrándolas, y además que el mensaje nombre esa tabla. En `modulos/bienes/src/db/textosDeLaAuditoria.test.ts` la lista exacta de columnas reservadas exigía las que había y ahora exige esas más los dos motivos.
- **Por qué es sensible:** el acta firmada es la base del inventario inicial (contrato 5.4.2), y un PDF cerrado como perdido deja de buscarse. Además afloja un control: si el PDF está en el almacén con el contenido registrado, no se exige otro PDF sano antes y otro después.
- **Qué mirar:** ¿se acepta que haber encontrado el PDF, con su contenido comprobado, alcance para saber que el almacén es el correcto, junto con el PDF bien guardado más reciente? Sin eso, un acta cuya primera carga se cortó no tendría salida en la primera toma de posesión. Como en las fotos, si el sistema usó otro almacén durante un tiempo, dos personas pueden dar por perdido un PDF que está en ese otro. ¿Quién investiga los PDF que aparecen en la lista?
- **Si está mal:** un PDF que existe puede quedar como perdido o huérfano. El archivo no se borra y queda registrado quién lo pidió, quién lo confirmó y qué se encontró; el estado, salvo uno perdido que reaparece dentro de los 30 días, no vuelve atrás. Para frenarlo alcanza con sacar las rutas de cierre: no cambian nada de lo que ya hacía la conciliación.
