---
id: T2-01
titulo: Red ferroviaria: velocidad máxima y carga por eje vigentes con su RTV, y precauciones de boletines en la consulta
etapa: 2
modulo: modulos/red-ferroviaria
estado: hecha
depende: []
requisitos: [REQ-RED-010]
requiere_humano: false
---

## Objetivo

Registrar la velocidad máxima y la carga por eje permanentes de cada segmento con su historia, y sumarlas al puerto `ConsultasDeRed` para que tráfico, boletines, STC y peaje las lean a una fecha. La consulta devuelve además las precauciones temporales vigentes que publica boletines, sin que cambien el valor permanente.

## Criterio de aceptación

- **Se construye sobre lo que ya existe.** Las capas `velocidad` y `carga-por-eje` ya tienen vigencia, correcciones y el acto que se pide si suben ([T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md)). No hay una segunda tabla de valores permanentes. Lo que se suma es el RTV, su fundamento y la autorización.
- **La misma regla por todas las rutas:** una suba no esquiva la autorización por `/red/correcciones` ni declarándola `mal-cargado`, con un test por ruta.
- **El RTV es una persona:** se guardan su nombre y su cargo, y no van en el evento ni en el log (Ley 25.326, art. 4), con test.

- Cada cambio de velocidad máxima o de carga por eje de un segmento es un registro nuevo con fecha desde, el RTV que lo decide y su fundamento; un aumento sin la autorización registrada se rechaza (test REQ-RED-010).
- La consulta a una fecha devuelve el valor vigente ese día, también para fechas pasadas después de un cambio (test REQ-RED-010).
- Agrega al puerto `ConsultasDeRed` (solo tipos en `src/contratos.ts`, implementación en `src/consultas.ts`) `velocidadVigente(conexion, { ramal, km, fecha })` y `velocidadesDeTramo(conexion, { ramal, kmDesde, kmHasta, fecha })`, que devuelven por segmento la velocidad máxima y la carga por eje permanentes, su fecha desde y su RTV, y aparte las precauciones vigentes que se superponen. La implementación se prueba contra la base.
- Fija el contrato de los eventos de restricciones de boletines, que todavía no existe (boletines requiere a una persona): se suscribe por nombre a `boletines.restriccion.incluida` y `boletines.restriccion.excluida` con esquema propio (lector tolerante, ADR 0009 §3) y documenta en `SPEC.md`, como eventos consumidos, sus campos mínimos: `renglonId`, `boletin` (número del boletín de vía), `linea`, `ramal`, `kmDesde`, `kmHasta`, `tipo` (`A` o `B`), `velocidad` (km/h, 0 en el tipo B), `seccion` (SB, opcional), `contacto` (opcional) y `rigeDesde`; la exclusión lleva `renglonId` y `rigeDesde`. Tráfico (T2-09, T2-12, T2-13), STC (T2-68) y boletines (T2-72, T2-73, T2-78) usan este mismo contrato. El suscriptor guarda la proyección en el esquema propio, es idempotente por `evento.id` y la precaución nunca pisa la velocidad permanente (test REQ-RED-010).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** el alta o el cambio de la velocidad máxima o de la carga por eje de un segmento, con su RTV y su fundamento, exige, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030), porque el mantenimiento de un ramal subcontratado es del subcontratista (contrato 21.1.1; el alcance sale de los responsables de T1-06); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403, y un subcontratista sobre un ramal que no administra también (test). Las lecturas del puerto y de las rutas de consulta no cambian.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-RED-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico anexo III y 25.2.14.2; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Puesta al día por la sesión de revisión, 2026-12-29: la tarea era anterior a las capas de la vía. Los tres primeros criterios mandan sobre los demás.
- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): se agrega la separación de funciones (concesionario, o subcontratista en sus ramales) para que un operador no cambie velocidades ni cargas por eje.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda el contrato de eventos fijado por el consumidor.
- **Sensible, prioridad alta:** decide quién puede fijar la velocidad máxima y la carga por eje, y guarda datos de personas.
- **Qué se hizo:**
  - Las tres rutas que escriben las capas `velocidad` y `carga-por-eje` piden `rtv: { nombre, cargo }` y el fundamento: el alta de un segmento, su corrección (`mal-cargado` o `cambio`) y la corrección del inicio de una importación. Sin él, 422.
  - Tabla nueva `decisiones_del_rtv` (migración `0032`): una fila por cambio, con el nombre, el cargo y la empresa de quien lo cargó. No guarda el valor, que sigue en `segmentos_de_capa`: no hay una segunda tabla de valores permanentes. `alcances_de_decisiones_del_rtv` guarda en qué km, vía y días una corrección hizo regir un valor que ya estaba.
  - El suscriptor `red-ferroviaria.precauciones-de-boletines`, que todavía no registra nadie (ver abajo), y sus tablas `precauciones` y `exclusiones_de_precauciones`. El contrato de los dos eventos de boletines está en el SPEC.md. Eventos nuevos: `precaucion-incorporada` y `precaucion-excluida`.
  - El puerto suma `velocidadVigente` y `velocidadesDeTramo`, y `GET /red/prestaciones` da lo mismo por HTTP.
- **La autorización de una suba** es el `acto` con su fecha que ya pedía T1-444. Hay un test por camino: `cambio`, `mal-cargado`, y dar de baja el segmento y volverlo a cargar.
- **El suscriptor queda exportado y sin registrar.** `suscriptorDePrecaucionesDeBoletines` (`src/worker.ts`) está fuera de la lista `suscriptores`, porque el registro es de `apps/worker`. Lo registra la T2-98, que se carga en el próximo plan, **antes** de que boletines empiece a publicar (T2-72, T2-73 y T2-78): lo que se publique sin él no llega a la red, y la consulta no daría esa precaución. Sus tests corren contra el suscriptor exportado.
- **Quién ve al RTV,** decidido por la sesión de revisión el 2026-12-30 por delegación. El puerto da `decisionDelRtvId`, sin nombre ni cargo (ADR 0009 §2), y con ese id se cumple el «su RTV» del criterio: quien necesite mostrar el nombre lo pide por HTTP con el usuario. Por HTTP (`src/aplicacion/quienVeAlRtv.ts`):
  - El concesionario ve el nombre, el cargo y el fundamento.
  - La CNRT ve el nombre y el cargo, y del fundamento solo que hay uno cargado. Su consulta se audita como las demás.
  - Un subcontratista que hoy mantiene todo el segmento ve los tres datos de lo que cargó su empresa, y de lo demás no.
  - El operador y los demás ven el valor, la fecha desde y que hay una decisión del RTV.
  - Fuentes: técnico 26.5.1, 26.5.2 y 27.13.1.3 (filas 06-105 y 06-150 de `docs/fuentes/hallazgos/06_PETG_p061-158.md`); Ley 25.326, arts. 5 inc. 2 b y 11 inc. 3 b. Interpretación: validar con el asesor.
  - Corregir el inicio de una importación pone el mismo motivo en las cuatro capas que trae el anexo III. En la clase y en la intervención seguía saliendo entero para la CNRT, el operador y las demás empresas: ahora se tapa en cualquier capa.
  - El fundamento también salía entero en `/red/segmentos-de-capa` y en lo que responde el alta o la corrección de un segmento, en `cambio` y en `respaldos`. Ahora sigue la misma regla: a quien no lo ve le dice «[reservado]». La ficha no lo trae. El módulo no tiene una exportación con estos campos.
  - Las otras rutas, miradas una por una: `/red/bajas-y-correcciones` da el motivo solo al concesionario, y no lista las correcciones de segmentos; `/red/importaciones`, `/red/capa`, `/red/relevar/*` y las actas de TdP no lo traen; las respuestas de una corrección le devuelven su propio motivo a quien la hizo. En el puerto tampoco sale.
  - **En los eventos** salía en claro, y un evento pierde la regla de quién lo ve. Dice «[reservado]» en `segmento-de-capa-registrado` (`cambio` y `respaldos`), `segmento-de-capa-corregido` e `inicio-de-importacion-corregido` (`motivo`), y también en `clase-de-via-cambiada`, que lo llevaba si antes se había corregido el inicio de la importación. No hay consumidores fuera del módulo: se buscaron los cuatro nombres en `modulos/`, `apps/` y `plataforma/`.
- **De quién es el valor de cada km:** de quien lo puso y, donde una corrección lo hizo regir por primera vez (otros km, otra vía u otros días), de quien decidió esa corrección. Se guarda al corregir, y las consultas cortan el segmento ahí. Si después se corre el tramo, sigue a la vía.
- **El km donde la vía pasa de doble a única:** `velocidadVigente` daba la doble que termina ahí, que puede ser más rápida que la única que empieza. Ahora cada vía se resuelve entre sus segmentos y los de la única, primero el que empieza en ese km o lo cubre. Da lo mismo que `velocidadesDeTramo` desde ese km.
- **Desde cuándo rige:** `vigenteDesde` es el día desde el que rigen seguidos ese valor y esa decisión en esos km. Antes era el inicio de la versión del segmento, que cambiaba al corregir solo un km o al correr el tramo. Si una parte de los km lo tiene desde antes, sale en otra fila con su fecha. Una corrección que toca varias versiones es una sola decisión. `vigenteHasta` sigue siendo la baja de la versión, y así lo dicen el tipo, el OpenAPI y el SPEC.
- **Datos nuevos para el acta (T1-611):** lo que hoy congela el acta de estas dos capas no cambió de forma. Lo nuevo es la decisión del RTV de cada valor: `decisiones_del_rtv.id`, que se busca por el cambio que respalda el valor o, en los km que agregó una corrección, por el de esa corrección (`decisionesDeLosSegmentos`, `src/aplicacion/decisionesDelRtv.ts`). Si se congela, va el id y no el nombre ni el cargo. Las precauciones son temporales y no se congelan.
- **Decisiones tomadas, por lo conservador:**
  - El RTV se pide en todo cambio de esas capas, también si el valor baja, si solo se corrige un km o si se corrige el inicio.
  - El subcontratista escribe solo el alta y la corrección de un segmento de esas dos capas, en los ramales de su alcance y si su empresa tiene hoy el mantenimiento de todos los km, los de antes y los de después. Con solo la circulación, con el mantenimiento vencido o con una parte de los km, 403. «Vigente» es hoy, y no el día desde el que rige lo que carga.
  - La importación del anexo III rechaza la fila si en esos km hubo alguna vez otra velocidad u otra carga por eje, también si la nueva es menor o si es igual a la última pero antes hubo otra: el listado no trae RTV. Se carga por segmento.
  - Un `rigeDesde` que en UTC no cae entre los años 1 y 9999 va a `mensajes_rechazados` como `no-valida`: la base no lo guarda. La misma lectura usa el cierre de un cruce irregular.
  - El subcontratista no da de baja ni corrige el inicio de una importación. Lo que no administra y lo que no existe le responden el mismo 403.
  - Una precaución rige en un día si rigió en algún momento de ese día en Argentina, y `rigeDesde` y `rigeHasta` dicen la hora.
  - Si no se puede saber dónde quedó una precaución después de correr un tramo, salen también los km del boletín.
  - Un renglón que llega otra vez con otros datos se rechaza y rige el primero: para cambiarlo, boletines excluye el renglón y publica otro.
  - Sin `empresa_id` en las tablas nuevas, como en todo el módulo: la red es una sola y se filtra por línea y ramal (ADR 0009 §2). Escribir fuera del alcance responde 403 y no 404, que es la regla del módulo; leer, 404.
- **Qué queda sin cubrir:**
  - Lo importado del anexo III y lo cargado antes de esta tarea no tiene RTV, y sale con `null`.
  - El primer valor en km que nunca tuvieron uno no es una suba y entra sin acto. Después del Acta de TdP ninguna ruta lo carga (409, carga inicial cerrada): si hace falta, es otra tarea.
  - El nombre o el cargo de un RTV mal escrito no se corrige: se registra una corrección nueva del segmento.
  - Para leer, el alcance del subcontratista es por ramal, no por los km que tiene asignados.
  - El fundamento del RTV sigue en claro en la auditoría, como todos los motivos (T1-500), y en los `respaldos` que congela el Acta de TdP, que no cambian de forma (T1-611). Ninguna ruta de la red muestra lo congelado.
  - Un evento ya publicado antes de este cambio no se reescribe: la rama no está integrada, así que ninguno llevó una decisión del RTV.
  - `/red/ficha` y `tramo`, del puerto, listan, en el km que comparten dos segmentos, el que termina en la doble y el que empieza en la única, cada uno con su vía y sus km. Es de antes de esta tarea (`atributosEn`, `src/dominio/capas.ts`) y no se tocó.
  - Que el RTV esté lo controla la aplicación, no la base.
  - Una inclusión rechazada es una precaución que la consulta no da. Queda en `mensajes_rechazados`, que no tiene pantalla ni aviso.
  - Boletines todavía no publica los eventos: se probó con eventos armados con el contrato. No hay pantalla.
- **Tests existentes que cambian:** cuatro archivos. `plugin.test.ts` y `apps/worker/src/composicion.test.ts` volvieron a como están en desarrollo.
  - `src/http/rutas.test.ts`: exigía la lista exacta de lecturas; exige la misma más `/red/prestaciones`. El de las fechas del año 0000 manda además `kmDesde` y `kmHasta`, que la ruta nueva pide.
  - `src/db/textosDeLaAuditoria.test.ts`: exigía la lista exacta de columnas marcadas `reservado`; exige la misma más las tres nuevas.
  - `src/http/correccionesDeCapas.test.ts`, cuatro tests «el alta pide el acto y la importación rechaza la fila»: exigían que una fila con 5 km/h (o 5 t) entrara por el listado en km que habían tenido 5 y, antes, otro valor. Ahora exigen que se rechace, y que el mismo valor entre por segmento con su RTV. Es el cambio que pidió la revisión.
  - En el mismo archivo, los cuatro de «una fila del anexo III que se rechaza porque una capa pide el acto»: exigen lo mismo, en otros km. Los de antes ya habían tenido 15 km/h y 17 t, y con la regla nueva las dos capas se rechazaban siempre.
  - `src/http/capasDelInventario.test.ts`, «lo mal cargado se corrige desde el principio, con su auditoría y su evento»: exigía que el evento de la corrección de una velocidad llevara el motivo entero; exige que lleve «[reservado]» en su lugar, y lo demás igual. La respuesta y la auditoría se siguen exigiendo como antes.
  - El entorno de los tests por HTTP (`src/http/entorno.test-utils.ts`) agrega el `rtv` a los pedidos de velocidad y de carga por eje que no lo traen: los tests anteriores siguen sin cambios y ninguno prueba que falte. Eso lo prueba `velocidadYCargaPorEje.test.ts`. También junta las consultas auditadas.
  - De los tests de esta misma tarea: el que decía que solo el concesionario ve al RTV pasó a ser uno por rol; el de «quién decidió» exige además el fundamento; el del subcontratista le asigna primero el mantenimiento, que antes no hacía falta. El de «desde un día, y con el valor cambiado después» exigía una fila del 5 al 11 y exige dos, 5 a 10 y 10 a 11, con la misma persona: el valor rige desde días distintos.
- **Tests primero:** los de los siete cambios de la segunda vuelta de la revisión se corrieron sin el código: 28 fallaron, todos por lo que faltaba. Los de la tercera vuelta (el km donde cambia la vía, el motivo en las demás capas, los eventos y la fecha), también: 10 fallaron. El paso de única a doble ya daba bien y queda como control.
- **Verificación:** con Node 24 y dos procesos: lint, tipos, límites y trazabilidad en verde. `modulos/red-ferroviaria`, `apps/api` y `apps/worker`: 208 archivos y 2551 tests, 2541 pasan y 10 fallan. Siete eran los de `correccionesDeCapas.test.ts` que cambian por la regla nueva del anexo III y uno, un dato mal armado en un test nuevo: se arreglaron. Los otros dos, de `worker.test.ts` y `particionDeSegmentos.test.ts`, tardaron más de cuatro minutos con la máquina cargada. Los cuatro archivos se volvieron a correr enteros y pasan. La corrida completa queda para el CI.
- **Revisión:** dos independientes sobre la segunda vuelta encontraron las cuatro cosas que arregla la tercera. Falta la independiente sobre la tercera.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** Para cargar o corregir la velocidad máxima o la carga por eje de un segmento de vía hay que decir qué Responsable Técnico de Vía (RTV) lo decidió, con su nombre, su cargo y el fundamento. Subir cualquiera de las dos sigue exigiendo el acto que lo autoriza. Ahora también puede escribir estos dos datos el subcontratista, solo si hoy mantiene todos los km del segmento; con solo la circulación no puede. Si alguien extiende un valor a otros km, ahí figura quien decidió extenderlo. Reimportar el anexo III ya no cambia un valor cargado, tampoco a la baja. La red puede guardar además las precauciones de los boletines de vía y mostrarlas aparte, pero esa parte todavía no está conectada. La consulta dice desde qué día rige cada valor con esa decisión, y en el km donde la vía pasa de doble a única da la velocidad de la única. El fundamento del RTV no sale en los avisos a otros módulos. En tests que ya estaban cambiaron cuatro archivos. `rutas.test.ts` y `textosDeLaAuditoria.test.ts` exigían listas exactas de rutas y de datos reservados, y exigen las mismas más lo nuevo. `correccionesDeCapas.test.ts` exigía que el anexo III pudiera volver a cargar una velocidad en km que ya habían tenido otra, y ahora exige que lo rechace. `capasDelInventario.test.ts` exigía que el aviso de una corrección de velocidad llevara el motivo, y ahora exige que diga «[reservado]».
- **Por qué es sensible:** El nombre y el cargo del RTV, y el contacto de una precaución, son datos de personas (Ley 25.326). Y subir la velocidad o la carga sin cumplir los requisitos se multa con 10.000 UP (anexo IV 5.2).
- **Qué mirar:** Quién ve al RTV. El concesionario ve su nombre, su cargo y el fundamento. La CNRT ve el nombre y el cargo, y que hay un fundamento, sin el texto. El subcontratista ve los tres, solo de lo que cargó su empresa en un segmento que mantiene entero. El operador y los demás ven el valor, la fecha y que hay una decisión, sin saber de quién. Los otros módulos reciben un número de decisión, sin el nombre ni el fundamento. ¿Está bien ese reparto, y que la CNRT no lea el fundamento? Interpretación: validar con el asesor. Mirá también que la T2-98, que conecta las precauciones, se integre antes de que boletines empiece a publicar: si no, faltarían precauciones en la consulta.
- **Si está mal:** Si alguien tiene que ver más o menos, se cambia quién lo lee y no se pierde nada, porque está guardado; lo que ya se vio no se puede deshacer. Un RTV mal escrito no se edita: se registra otra corrección, y la anterior queda. Si el subcontratista no debía poder escribir, hay que quitarle el permiso y revisar lo que cargó, que queda con su autor.
