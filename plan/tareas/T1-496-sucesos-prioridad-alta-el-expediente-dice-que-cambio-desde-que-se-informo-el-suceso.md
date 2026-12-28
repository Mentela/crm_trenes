---
id: T1-496
titulo: Sucesos: prioridad alta: el expediente dice qué cambió desde que se informó el suceso
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-442]
requisitos: [REQ-SUC-008, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

El expediente ya dice si se corrigió la marca «fuera de la concesión» de un suceso informado ([T1-442](T1-442-sucesos-revisar-los-registrados-antes-de-cargar-la-red.md)). Pero `PATCH /sucesos/:id` también puede cambiar el km, el ramal, la hora y otros datos, y el expediente no lo dice. La autoridad recibiría datos distintos de los informados, sin aviso. **Tiene que estar antes de entregar el primer expediente real.**

## Criterio de aceptación

- El expediente lista, aunque se pida sin los reservados, cada dato del suceso que cambió desde que se informó, con el valor anterior, el nuevo y la fecha del cambio.
- Un texto reservado figura como cambiado, sin ninguno de los dos valores.
- No lleva el motivo ni quién lo cambió.
- Se guarda en la misma transacción que el cambio, en una tabla del módulo a la que solo se agrega.
- Se saca la cita «técnico 8.3» de la regla de que un suceso cerrado no cambia: es una decisión nuestra. Está en `investigacion.ts`, `sucesos.ts`, `hechoRelevante.ts` y `db/esquema.ts`. La migración 0012 no se toca.
- La cabecera de `src/dominio/columnasDeLaExportacion.ts` dice que las columnas públicas incluyen también textos escritos a mano que se decidió no reservar.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.4.2 y 24.3.3; REQ-SUC-008 y REQ-SUC-017.

## Notas

- **Sensible, prioridad alta:** es lo que se entrega a la autoridad.
- Pedida por la sesión de revisión en la PR #510, 2026-12-25. Lo de la cabecera viene de [T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md) (PR #514).

### Qué se hizo (2026-12-28)

- `sucesos.cambios_del_suceso` (migración 0039): una fila por dato que cambió, con la versión, el campo, el valor anterior, el nuevo y la hora. `crm_app` lee y agrega, nada más; ni la dueña cambia o borra una fila. No tiene motivo ni autor. Sale en el expediente con y sin los reservados, en la exportación general y en la completa.
- **Se guarda todo cambio desde el alta**, en cualquier estado del suceso y se haya comunicado o no. **Es más de lo que pide el criterio**, que habla de lo que cambió «desde que se informó». Lo decidió la sesión de revisión el 2026-12-28, por delegación de Lorenzo («Interpretación: validar con el asesor»). El motivo: el envío a la autoridad se registra después de hecho, con la hora declarada (`enviadaEn`). Si se manda a las 10:00, se corrige el km a las 10:30 y se registra el envío a las 11:00, ese cambio no quedaría y no se puede reconstruir.
- El alta no deja filas. `POST /sucesos/:id/informar` deja la suya, en el campo `estado`: dice cuándo pasó a «informado». Las comunicaciones llevan su hora. Todo va al expediente, también lo anterior a informar.
- **Columnas reservadas:** `valor_anterior_reservado` y `valor_nuevo_reservado`, marcadas `reservado` en la migración. Llevan los valores de seis campos escritos a mano: `tren`, `locomotora`, `origen`, `destino`, `clima` y `magnitud.vagones`. Lo decidió la misma sesión.
- `src/aplicacion/cambiosDelSuceso.ts` compara la fila entera como quedó en la base con la de antes, en la misma transacción. Una columna nueva entra sola, sin valores, y un test falla hasta que se la clasifique. Lo mismo una parte nueva de `magnitud` o de `noAplica`.
- La base tiene las mismas dos listas de campos con valores, una para cada par de columnas, y rechaza cualquier otro valor: si el código fallara, un texto reservado no entra.
- `manifiesto.json` lleva `notas`: la lista empieza en el alta, no dice si lo que decía antes ya se había informado (el parte diario y el registro semestral no figuran en el expediente), una lista vacía no prueba que no hubo cambios antes de existir la tabla, qué quiere decir una fila sin valores y cuándo salen en esta tabla los de esos seis campos. El texto es `NOTA_DE_LOS_CAMBIOS_DEL_SUCESO`, de `@crm/sucesos/contratos`.
- Se sacó «técnico 8.3» de la regla de que un suceso cerrado no cambia, en los cuatro archivos. La cita sigue donde habla de la investigación y del cierre. La 0012 no se tocó.
- La cabecera de `columnasDeLaExportacion.ts` dice que hay columnas públicas escritas a mano. OpenAPI y `SPEC.md` al día.

### Todo lo que cambia un suceso después del alta

Se siguió cada `insertInto` y `updateTable` de `src/aplicacion/`. Un test exige que cada función que escribe la fila del suceso registre sus cambios.

| Escritura | Queda en la lista | Por qué |
| --- | --- | --- |
| Alta (`POST /sucesos`) | No | Es el punto de partida |
| `PATCH /sucesos/:id` | Sí, en cualquier estado | También lo que se recalcula con ella: el registro, los datos faltantes, los motivos del hecho relevante, el tramo y la marca de la concesión |
| El conductor y el jefe de tren, por el mismo `PATCH` | Sí, sin valores | Son datos del aviso y se guardan en la tabla reservada |
| Víctimas y heridos informados (los afectados) | Sí | Son cantidades del suceso y cambian por el `PATCH` |
| `POST /sucesos/:id/informar` | Sí | La fila del `estado` marca cuándo se informó |
| Corrección de ubicaciones (T1-442) | Sí, en cualquier estado | Deja su fila también en `correcciones_de_ubicacion`: esta lista tiene que estar completa por sí sola |
| Descarte del hecho relevante | Sí, sin valores | El fundamento es reservado y tiene su tabla |
| Inicio de los trabajos y normalización | Sí | Cambian la hora de inicio, el estado y la hora de normalización |
| Cierre | Sí | Cambia el estado y la hora. Quién cerró no figura |
| Relojes | No | Se calculan con los datos del suceso y tienen su tabla, con sus horas |
| Testigos y víctimas (`POST /sucesos/:id/personas`) | No | Solo se agregan, a la tabla reservada, con su hora |
| Expediente (`conOperador`, `conDanos`, paso a nivel, operadora) | No | Dicen qué documentos hacen falta; no son datos del suceso. Tienen su versión y no cambian una vez presentado |
| Documentos, versiones y firmas | No | Cada corrección es una versión nueva y la anterior queda |
| Investigación y medidas | No | Tienen su tabla. Sus textos son reservados y se pueden reservar a mano (T1-494): ninguno puede aparecer en esta lista |
| Daños, bienes y costos | No | Bienes y costos solo se agregan; la reconstrucción avanza con su fecha |
| Comunicaciones, constancias, validaciones, avisos, difusión, documentos a la CNRT, arrollamientos, pedidos de informe, convenios y demandas, órdenes y cierre del paso | No | Son registros propios que cuelgan del suceso, con su fecha |
| Evidencias, cargas, conciliaciones, alertas del worker y plan de respuesta | No | No tocan ningún dato del suceso |

### Cómo se clasificó cada campo

- **Con los dos valores, públicos:** `linea`, `ramal`, `km`, `fuera_de_la_concesion`, `tramo_id`, `estado`, `clase`, `categoria`, `subtipo`, `gravedad`, `registro`, `no_conformidad`, `hora_suceso`, `hora_conocimiento`, `con_terceros`, `victimas_fatales`, `heridos_graves`, `heridos_leves`, `interrumpe`, `afecta_via_principal`, `incendio`, `derrame`, `dano_ambiental`, `danos_via_m`, `acceso_vehicular`, el dato de cada «no aplica», `datos_faltantes`, `motivos_de_hecho_relevante`, `inicio_trabajos`, `normalizado_en` y `cerrado_en`. Son catálogos, códigos, números, fechas y marcas.
- **Con los dos valores, reservados:** `tren`, `locomotora`, `origen`, `destino`, `clima` y `magnitud.vagones`. El valor vigente sale siempre en el expediente, pero se escriben a mano sin ningún control y el que se corrigió pudo nombrar a alguien. Sin los datos reservados, la fila dice solo que el dato cambió.
- **Sin valores:** `otros_datos`, `descarte_de_hecho_relevante`, el fundamento de cada «no aplica», `magnitud.detalle`, `conductor` y `jefe_tren`. Son reservados y ya tienen su tabla: el valor anterior de los textos está en `textos_de_la_auditoria`, y las personas, en `personas_del_suceso`.
- **No se listan:** `id`, `numero`, `empresa_id`, `registrado_por`, `registrado_en`, `version`, `actualizado_en`, `conservar_hasta` y `cerrado_por`.

### Dónde salen los valores de esos seis campos

Es lo que pasa con las dos columnas de esta tabla. La auditoría es otra cosa: ver «Límites».

| Paquete | Las dos columnas reservadas |
| --- | --- |
| Expediente sin `incluirReservados`, con el rol o sin él | No salen; figuran en `manifiesto.excluidos` |
| Expediente con `incluirReservados` | Salen |
| Exportación general | No salen, tampoco con el rol `datos_reservados`: esa exportación nunca lleva lo que marca una migración (como en T1-532) |
| Exportación completa sin los reservados | No salen |
| Exportación completa con los reservados | Salen |

### Límites

- **La exportación completa no lleva hoy la nota del manifiesto.** Lleva la tabla, pero su `manifiesto.json` lo arma `apps/worker`. La nota se exporta desde `@crm/sucesos/contratos` para que la sume otra tarea.
- **La lista no alcanza para saber si algo ya se había informado.** El parte diario y el registro semestral llevan a la CNRT el ramal, el km, la gravedad y las víctimas, y su envío (`envios_a_la_cnrt`) no sale en el expediente de un suceso. La nota lo dice.
- **La auditoría sigue llevando en claro el valor anterior y el nuevo de esos seis campos**, como antes de esta tarea (`RESERVADOS_EN_LA_AUDITORIA` no los incluye), y sale entera en `auditoria/registro.csv` de la exportación completa, también sin los reservados. No está en el expediente ni en la exportación general. **Falta abrir una tarea** que los reserve en la auditoría **antes de cargar datos reales**: la cadena no se puede corregir después. El valor anterior ya queda en `cambios_del_suceso`.
- **El texto de una comunicación se arma al registrarla.** Si se corrige un dato entre el envío y su registro, la comunicación queda guardada con el dato corregido, no con el que se mandó. Esta lista es lo que muestra la diferencia. Ya era así.
- **Lo cambiado antes de la 0039 no se puede reconstruir** en esta tabla. Hoy no hay datos reales. El expediente no lo afirma: lo dice el manifiesto.
- Volver a cargar el conductor o el jefe de tren deja fila aunque sea el mismo dato, porque el módulo ya lo trata como una corrección: si no, el expediente sin reservados confirmaría un dato reservado (Ley 25.326, arts. 9 y 10; T1-485). La nota del manifiesto dice «se cargó, se modificó o se volvió a cargar».
- La lista no dice quién, pero el id de quien guardó un texto sale, como antes, en su fila de `textos_de_la_auditoria`.
- Sumar un campo con valores pide una migración, además de la lista del dominio. Es a propósito.
- La API devuelve `notas` en el manifiesto; las pantallas no cambian.
- Dos tests conservan el nombre viejo, `cambiosDesdeInformado.test.ts` y `cambiosDelInformado.test.ts`: el control previo al commit toma un test renombrado como borrado, y mover tests lo decide una persona (`PERMITIR_TESTS`). No se usó.

### Asserts que cambiaron

De los que ya están en `desarrollo`, ninguno. De los de esta PR, por las decisiones de la sesión de revisión:

| Test | Exigía | Exige ahora |
| --- | --- | --- |
| `src/http/cambiosDesdeInformado.test.ts`, lo editado antes de informar | Que ni lo editado antes ni el informe dejaran fila | Que las dejen los dos, y que el alta no |
| El mismo, la corrección de ubicaciones | Que la de un suceso sin informar no dejara fila | Que la deje |
| El mismo, los textos reservados o escritos a mano | `magnitud` entera sin valores, 11 filas, y ningún valor de los seis campos en la tabla, tampoco con los reservados | `magnitud.vagones` y `magnitud.detalle` por separado y 13 filas con la del estado; sin los reservados, lo anterior no está en ningún archivo; con ellos, el expediente lleva los de esos seis y de ningún otro |
| El mismo, la edición, volver a cargar el conductor y el descarte, la normalización y el cierre | Solo las filas posteriores a informar | También la del paso a «informado» |
| El mismo, la exportación general por empresa | Una fila por suceso | Dos: el paso a informado y el km |
| El mismo, el manifiesto | Dos frases de la nota. Después, también «anterior al primer envío» y «corrección de la carga» | La nota de `src/contratos.ts` entera y sus partes. Las dos últimas ya no: afirmaban algo falso si el parte diario se había enviado antes. En su lugar, que no dice si lo que decía antes ya se había informado, que esos envíos no figuran en el expediente y que lo de los seis campos vale para esta tabla |
| El mismo, una sola transacción | Que el `PATCH` de un suceso informado se deshaga entero si algo falla | Lo mismo en uno registrado, y también el paso a informado |
| El mismo, los casos de uso que escriben el suceso | Que cada archivo registre los cambios | Que lo haga cada función |
| `src/dominio/cambiosDelInformado.test.ts` | Ningún cambio si estaba «registrado» | Los cambios en cualquier estado |
| `src/db/migracion0039.test.ts` | Ninguna columna reservada, y que la base rechace el valor de los seis campos | Dos columnas reservadas, y que la base acepte ahí solo los de esos seis y en las públicas los rechace |

### Correcciones de la segunda revisión (2026-12-28)

Los dos hallazgos se reprodujeron y son reales. Ninguno cambia lo decidido ni lo que se guarda.

- **La nota tomaba por corrección de la carga el cambio de algo ya informado.** Reproducido por ruta: se envía el parte con el km 210,5, se corrige a 99,5, y el expediente no nombra el parte ni su envío. El test nuevo y el del manifiesto se vieron en rojo antes de cambiar la nota.
- **«Para la revisión final» decía que los valores de los seis campos no salen sin los reservados.** Es cierto en esta tabla y falso en la auditoría de la exportación completa. Se corrigió esa sección, la nota, el SPEC y OpenAPI. Reservarlos en la auditoría queda para otra tarea (ver «Límites»).

### Verificación

Tras la segunda revisión, con la base y el almacén reales: lint, tipos, límites y trazabilidad en verde, y Vitest sobre `modulos/sucesos` entero en verde. Lo que sigue es de la entrega anterior.

Con Node 24, la base y el almacén reales: lint, tipos, límites y trazabilidad en verde; Vitest sobre `modulos/sucesos`, `apps/api` y `apps/worker` (184 archivos, 2948 tests) en verde. Los tests de estas decisiones se vieron en rojo antes del código: 24 de los 28 de los tres archivos; los otros 4 fijan lo que no cambia. Ningún guardián de `apps/worker` pidió clasificar la tabla.

- En `apps/datos-de-prueba` fallan 8 tests de `cargar.test.ts`, que esperan que su bucket no exista: en el MinIO compartido de esta máquina ya existe. Es lo mismo que anotaron T1-527 y T1-532.
- `pnpm verificar` entero, con cobertura, y Playwright quedan para el CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** el expediente de un suceso dice, aunque se pida sin los datos reservados, cada dato que cambió desde el alta: cuál, qué decía, qué dice y cuándo. No dice quién ni por qué. Incluye lo que se corrigió antes de informar, y una fila dice cuándo pasó a «informado». Es más de lo que pedía la tarea y lo decidió la sesión de revisión: el envío a la autoridad se registra después de hecho, y sin esto se podía perder una corrección. Lo que decían y lo que dicen el tren, la locomotora, el origen, el destino, el clima y los vagones sale en esta lista solo si el expediente, o la exportación final, se piden con los datos reservados; sin ellos, figuran como cambiados. El dato vigente sale siempre, como antes. **Pero la exportación final lleva también la auditoría entera, y ahí esos seis datos salen en claro, lo que decían y lo que dicen, aunque se pida sin los reservados.** Ya era así antes de esta tarea y no se cambió: falta una tarea que lo tape antes de cargar datos reales, porque la auditoría no se puede corregir después. Los demás textos reservados, el conductor y el jefe de tren figuran como cambiados, siempre sin los valores. La aplicación (`crm_app`) recibe un permiso nuevo en la base: leer y agregar en `cambios_del_suceso`, sin cambiar ni borrar. El manifiesto explica cómo se lee la lista, que una vacía no prueba que no hubo cambios y que no dice si lo anterior ya se había informado: el parte diario y el registro semestral a la CNRT también llevan datos del suceso y no figuran en su expediente. Ya no se cita un artículo para decir que un suceso cerrado no cambia: es una decisión nuestra. No cambió ningún assert que ya estuviera integrado.
- **Por qué es sensible:** es lo que se entrega a una autoridad. Antes podía recibir un km, una hora o una cantidad de heridos distintos de los informados, sin aviso. Además guarda textos escritos a mano que pueden nombrar a una persona (Ley 25.326).
- **Qué mirar:** ¿está bien que esos valores (los del tren, la locomotora, el origen, el destino, el clima y los vagones) salgan en la lista solo con los datos reservados, y que la autoridad vea también lo que se corrigió antes de informar? ¿Y está bien que las correcciones de la investigación, las medidas y los daños no estén en esta lista?
- **Si está mal:** lo guardado no se puede cambiar ni borrar. Que esos valores salgan siempre en la lista, o que no salga lo anterior a informar, se cambia en la exportación, sin tocar lo guardado; lo primero pide también una migración que quite la marca `reservado`. Si una persona pide suprimir su nombre de un valor guardado, hace falta una migración que lo permita. Si otro campo tenía que ir con valores, se agrega para adelante con una migración; los ya guardados sin valores quedan así. Los plazos, los avisos y los partes no cambian en ningún caso.
