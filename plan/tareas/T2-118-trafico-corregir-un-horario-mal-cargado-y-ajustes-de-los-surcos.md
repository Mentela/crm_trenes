---
id: T2-118
titulo: Tráfico: corregir un horario mal cargado y ajustes de los surcos
etapa: 2
modulo: modulos/trafico
estado: hecha
depende: [T2-09]
requisitos: []
requiere_humano: true
---

## Objetivo

La sesión de revisión probó los surcos de [T2-09](T2-09-trafico-surcos-diagramas-y-horarios.md) y encontró ocho cosas que no aceptan un horario imposible, pero conviene arreglar antes de conectar las rutas.

## Criterio de aceptación

- **Un tipo de tren mal cargado se puede corregir.** Hoy el número queda tomado para siempre, y un tren de pasajeros cargado como carga rige sin acto. El mismo tren se da de alta de nuevo con otro tipo cuando el surco anterior ya dejó de circular o no llegó a regir. Nunca hay dos a la vez: lo exige también la base (tests, uno simultáneo).
- **Una versión de pasajeros rechazada o cargada por error se puede descartar,** con un motivo de una lista cerrada y auditoría. La lista separa las que ya no se pueden aprobar (tests).
- El 422 dice el día real en que el tren no cumple, también si la precaución empieza cuando el tren ya pasó (test).
- Un punto en el borde de un tramo (km 20, con tramos de 0 a 20 y de 21 a 60) es de ese tramo (test).
- Un cambio que cruza la medianoche esperando la auditoría no cambia un día ya empezado: la fecha se vuelve a mirar después de auditar. Otro test falla si la fecha no se mira dentro de la transacción.
- La base rechaza un `registrada_en` muy distinto de su propia hora, con una tolerancia chica, o el `SPEC.md` dice el límite.
- El cálculo del recorrido no frena a la API: hoy, en un ramal con muchos segmentos, la deja hasta 1 segundo sin atender. `pedazosDe` (`src/dominio/recorrido.ts`) mira solo lo que toca el trayecto. La nota fija un máximo medido y lo cuida un test sin cronómetro, por cantidad de pedazos o de comparaciones.
- Un surco tiene un tope de ramales, con su 422 (test). Con 100, el alta ocupa hoy una conexión entre 15 y 20 segundos.
- El 409 del alta dice que el surco puede estar en ramales que esa persona no ve. El `SPEC.md` aclara que `rige.hasta` sí deja saber que hay otra versión: no se oculta, porque decir que sigue sin fin sería falso.
- OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-TRA-005; la nota de T2-09

## Notas

- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma el cálculo que frena a la API (revisión de la PR #662). El 409 del alta se prueba con un concesionario limitado a un ramal.
- **Sensible, prioridad media, antes de conectar las rutas.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Va antes de T2-48 y T2-89.
- Pedida por la sesión de revisión al leer la PR #662, 2026-12-31.
- **Criterios sumados por la sesión de revisión (2026-12-31),** que la próxima PR de plan agrega al texto:
  - El 409 del alta es neutro cuando quien pide no puede ver el surco que ya está: dice que ese número no está disponible para ese operador en la línea y a quién consultar, sin mandar a versionarlo. El `SPEC.md` dice que igual revela que el número está tomado. Reemplaza al criterio del 409 de arriba.
  - `pedazosDe` se queda primero con los segmentos y las precauciones que tocan el trayecto. La nota fija un máximo medido y lo cuida un test sin cronómetro. Va con el tope de ramales, que se elige midiendo.
- **Hecha (2026-12-31, corrida autónoma), entera en una PR.** Migración `0010-corregir-un-surco.sql`, y tests en `src/http/correccionDeSurcos.test.ts`, `src/db/surcos.test.ts` y `src/dominio/recorrido.test.ts`.
  - **Corregir el tipo:** el mismo tren se da de alta de nuevo con otro tipo y el surco nuevo queda en lugar del anterior, que no cambia más. El anterior tiene que haber dejado de circular para el primer día del nuevo, o no haber llegado a regir. El diagrama de un día pasado sigue diciendo el tipo con que circuló. Son dos pasos, sacar de circulación y dar de alta: si el tren todavía circula, el 409 lo explica.
  - **Nunca dos a la vez, y lo exige la base:** un índice único deja un solo surco sin `reemplaza_a` por tren, y otro deja que a cada uno lo reemplace uno solo. Los controles que miran otras filas toman antes el candado del surco, así que valen aunque la aplicación no tome ninguno (test con dos transacciones a la vez, en SQL directo).
  - **Descartar** es `POST /trafico/surcos/:id/descarte`, con `{ version, motivo }` y el evento `trafico.surco.descartado`. Vale para la última versión de pasajeros sin su acto. Como esa nunca rigió, no cambia ningún día. Descartada la última, la anterior que seguía en trámite se puede aprobar, y se vuelve a medir.
  - **La lista:** `sinAprobar=true` deja solo las que esperan su acto y `vencidas=true` trae las que ya no se pueden aprobar.
  - **El día del 422:** si la precaución empieza cuando el tren ya pasó, dice el próximo día que circula.
  - **El borde de un tramo:** en la punta del recorrido se pregunta además por el tramo que termina justo ahí, y también se mira si ese tramo ya tiene cargada su baja.
  - **Medianoche:** la fecha se mira al entrar a la transacción y otra vez después de auditar. El acto que cruza la medianoche da 409 `vigencia-ya-empezada`; el alta y la versión, 422.
  - **La hora de registro:** la base rechaza una que se aparte más de cinco minutos de la suya, y la API contesta 503 `reloj-desfasado`. Los tests del módulo usan un reloj de otro día: la dueña de la base de prueba apaga ese control, y solo ese, y dos tests lo prenden.
- **Medido el 2026-12-31, con la máquina cargada:**
  - **Ramales:** contra la red real, un alta tarda unos 0,1 s por ramal: 0,8 a 1,2 s con 10, 1,3 a 1,8 s con 15, 1,6 a 4,7 s con 20 y 2,3 a 5,6 s con 30. El tope queda en **15**: con 20 ya se acerca a los 5 s que un pedido espera una conexión. Es una constante (`MAXIMO_DE_RAMALES`). «Interpretación: validar con el asesor» si algún tren real pasa por más.
  - **El trayecto:** medir un día con 200 puntos, 2.000 segmentos y 2.000 precauciones en un ramal pasó de 164 a 31 ms; con un solo par de puntos que los recorre todos, de 28 a 2 ms. Máximo: cada par mira solo lo que toca, y en ese caso son 7.960 miradas contra 796.000 de antes. El test cuenta miradas, no tiempo. `recorridoDeReferencia.test.ts` no se tocó y sigue en verde.
- **Decisiones tomadas, por lo conservador** («Interpretación: validar con el asesor»):
  - Una versión que ya tiene su acto no se descarta, tampoco si todavía no empezó: la concesionaria no deja sin efecto lo que aprobó la autoridad. Se carga otra versión.
  - Para corregir el tipo de un tren con una versión que todavía se puede aprobar, primero se la descarta: así nadie pierde un trámite sin querer. La que se venció sin su acto no hace falta.
  - Quien está limitado a unos ramales no corrige el tipo de un surco que no puede cambiar: recibe el 409 neutro aunque el otro ya no circule.
- **Segunda vuelta (2026-12-31), en la misma PR.** Cuatro casos que dos lecturas independientes reprodujeron, y el paso de pasajeros a otro tipo.
  - **Versionar sin ver la descartada:** quien está limitado a unos ramales manda la última versión que puede ver y la suya se numera después de la más alta de todas. Quien ve la más alta tiene que mandar esa. Si están todas descartadas, vale también la última que ve. Al aprobar o descartar tampoco se le dice que hay otra: antes, el 409 `version-descartada` lo revelaba. El salto en los números sí deja saber que hubo otra, y el `SPEC.md` lo dice.
  - **Más estricto que antes:** si mientras se mide el horario alguien descarta la última que esa persona ve, da 409. Límite: un descarte hecho entre que leyó el surco y mandó el cambio no se nota, porque el número es el mismo. Ya era así, y un test existente lo pide (`versionar(id, 2)` después de descartar la 2).
  - **La baja que espera su acto:** el 409 del alta dice que falta registrarlo, y no que se la descarte.
  - **Un surco ya reemplazado:** aprobar o descartar da 409 `surco-reemplazado`, también si lo reemplazan en el medio. La base también rechaza el descarte.
  - **«Sin acto a tiempo»** vale recién cuando empezó la vigencia: antes, 422. Lo exige también la base, con el día argentino de la hora de registro.
  - **Dejar de ser de pasajeros pide un motivo escrito** (`motivoDeLaCorreccion`; 422 si falta). Alcanza una persona, como lo decidió la sesión de revisión. En las demás correcciones es opcional, y en un alta que no corrige nada, 422. La base también lo exige.
  - **El motivo es reservado:** va a `motivos_de_correccion_de_surco`, con la columna marcada `reservado`. La auditoría y el evento llevan el id. Lo lee solo la concesionaria; la CNRT, los operadores, los subcontratistas y otra concesionaria ven el id y `texto: null`. La exportación sin los reservados no lo lleva, y no hizo falta tocar nada fuera del módulo.
  - **El vínculo y el historial:** antes la respuesta no decía nada: `reemplaza_a` estaba solo en la base y en la auditoría. Ahora van `reemplazaA` y `reemplazadoPor`, también en las listas y el diagrama, y `historial` en la lectura de uno. Al que no puede ver el otro surco no se le nombra, ni el motivo.
  - **Ya estaba hecho y se comprobó con un test:** el surco anterior no se borra ni cambia de tipo, y los días que circuló como de pasajeros siguen así en el diagrama.
- **Tercera vuelta (2026-12-31), en la misma PR.** Tres puntos que dos lecturas independientes reprodujeron.
  - **El surco reemplazado:** si quien pide no ve el que quedó en su lugar, versionar, aprobar y descartar dan 409 `tren-no-disponible`: ese surco ya no se puede cambiar, y a quién consultar. Antes el 409 le decía que el tren tenía otro surco de otro tipo.
  - **El que todavía circula:** si no lo ve, el alta y la versión dan el mismo 409 neutro, con el mismo cuerpo que cuando el número lo tiene un surco ajeno. Se mira versión por versión, porque un surco puede tener una que ve y otra que no. A quien ve todo se le dice el tipo del surco que circula, y no el del último.
  - **El trámite que se perdía:** el alta con otro tipo mira cualquier versión de pasajeros que todavía se puede aprobar, y no solo la última. Pide descartarla y dice por cuál empezar.
  - **Los demás 409, 404 y 422 de los surcos,** recorridos con la misma pregunta. Apareció uno más: aprobar o descartar un número de versión que esa persona no ve, entre dos que ve, le decía que estaba descartada o que tenía una posterior. Ahora contesta como si no existiera. Lo que no se puede ocultar está en el `SPEC.md`: que el número está tomado, desde qué día queda libre si se prueban fechas, y que hay una versión que no ve (por el 404 al cambiar un surco que sí lee, `rige.hasta` y el salto en los números).
  - **Queda sin resolver:** un motivo hecho solo de caracteres invisibles (U+0085, por ejemplo) se acepta con 201. Lo que el módulo usa para los textos vacíos (`textoAdmitido`) tampoco los mira, y es de todas sus rutas: cambiarlo no es de esta tarea.
- **Para [T2-48](T2-48-api-inyectar-red-en-trafico-acceso-y-peaje.md):** la marca «fue de pasajeros» sale de `reemplazaA.tipo`, que ya viene en `GET /trafico/surcos` y dice el tipo del surco anterior, si quien pregunta lo ve. Si el tren se corrigió más de una vez, el tipo de los de más atrás está en `historial`. Para el filtro, en la base: los surcos del mismo tren (`empresa_id`, `linea`, `operador_empresa_id` y `tren`, con el índice `surcos_por_tren`) con `tipo = 'pasajeros'` y con el alcance de quien lee. La marca y el filtro no están hechos.
- **Para [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md):** hay una ruta más, `POST /trafico/surcos/:id/descarte`, en la misma colección y con el recurso `trafico.surco`. **Para T2-89 y T2-48:** un test que escriba surcos con un reloj que no es el de la base recibe 503. Usa la hora real, o apaga ese control como `src/db/horaDeLaBase.test-utils.ts`.
- **Asserts existentes que cambiaron, ninguno más débil:**
  - `src/http/plugin.test.ts`: exigía 30 rutas y ahora 31, con el permiso exacto de la nueva.
  - `src/http/surcos.test.ts`, «tiene operador, tipo de tren, origen…»: la versión lleva además `descarte: null`, que se exige.
  - `src/http/surcos.test.ts`, «una precaución que la red ya tiene con fecha posterior…»: exigía «Desde el 2027-09-01» para un tren de las 08:00 y una precaución que empieza ese día a las 23:00, y «Desde el» 25 de abril para una que empieza a las 09:00. Ahora exige el día siguiente en los dos casos: es el error que pide corregir esta tarea.
  - De la segunda vuelta, en tests de esta misma tarea y en uno de T2-09:
    - `src/http/correccionDeSurcos.test.ts`, «el motivo es de la lista cerrada…»: exigía 201 para los tres motivos en un horario que todavía no empezó. Ahora exige 201 para `rechazada` y `cargada-por-error` y 422 para `sin-acto-a-tiempo`; otro test exige su 201 desde el primer día de la vigencia.
    - Los otros dos tests de ese archivo que pasan un tren de pasajeros a otro tipo («el alta con otro tipo no se pisa…» y «el que no llegó a regir…») mandan ahora el motivo. Sus asserts no cambiaron.
    - `src/http/surcos.test.ts`, «los dos textos libres piden no escribir datos de personas…»: la lista exacta de textos libres suma `motivoDeLaCorreccion`, y exige que su ayuda diga que es reservado.
  - De la tercera vuelta, en `src/http/correccionDeSurcos.test.ts`, «en un surco ya reemplazado no se aprueba ni se descarta nada…»: la preparación daba por bueno (201) un alta que perdía la versión 1, que todavía se podía aprobar. Ahora la que se puede aprobar es la 2 y se la descarta antes. Exigía 409 `surco-reemplazado` al descartar la 2 y al aprobar las dos; exige lo mismo, y además al descartar la 1.
- **Tests en rojo antes:** con la migración y sin el resto del código fallaron los 21 de `correccionDeSurcos.test.ts` (cuatro, por un error del propio test que después se corrigió), y el que cuenta miradas dio 796.000. Después se rompió de a una cosa: no mirar la fecha después de auditar (en el alta y la versión, o en el acto), no mirarla dentro de la transacción, sacar el candado de la base, cada uno de los dos índices únicos, el candado del alta, el 409 neutro o el borde. Cada una hizo fallar al menos un test.
- **Rojo de la segunda vuelta:** con la migración y sin el resto del código fallaron 17 de los tests por ruta. Después se rompieron de a una doce cosas: mirar el reemplazo al aprobar y al descartar, el descarte simultáneo, la última vista, la numeración, quién lee el motivo, el alcance de los vínculos y del motivo, la baja que espera su acto, el motivo cierto y el orden de las descartadas. Cada una hizo fallar al menos un test.
- **Rojo de la tercera vuelta:** sin el código fallaron los nueve tests nuevos que piden un cambio; el décimo, que una versión con una posterior aprobada no traba el alta, cuida que no se pida de más. Después se rompieron de a una tres cosas: de qué surco es la fecha, la posterior aprobada y el trámite que no se ve. Cada una hizo fallar al menos un test.
- **Verificación de la tercera vuelta, con Node 24:** lint, límites, trazabilidad y tipos de tráfico en verde; `modulos/trafico` entero (422 tests) en verde. No se corrieron otra vez `apps/api` ni `apps/worker`: no cambió ningún contrato ni la base, y quedan para el CI. `/delta4c-dev:revision` no se corrió.
- **Verificación de la segunda vuelta, con Node 24:** lint, límites, trazabilidad y tipos (tráfico, API, worker y datos de prueba) en verde; `modulos/trafico` entero (412 tests) y `apps/api` con `apps/worker`, exportación incluida (1.135 tests), en verde. En esa corrida se reinició la base y fallaron 37 tests de tres archivos; repetidos los tres enteros, pasaron. La corrida completa queda para el CI. `/delta4c-dev:revision` no se corrió.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** Un tren cargado con el tipo equivocado ahora se puede corregir: se saca de circulación y se da de alta de nuevo con el tipo que corresponde. Los dos horarios quedan vinculados, y el historial del tren dice qué tipo tuvo, desde cuándo y con qué acto. Lo que ya circuló se sigue leyendo como circuló. Si deja de ser de pasajeros hay que escribir por qué; ese motivo lo lee solo la concesionaria, y los demás saben que está y que no se les muestra. Nunca quedan dos horarios del mismo tren para un mismo día, aunque dos personas lo carguen a la vez. Un horario de pasajeros que la autoridad rechazó, que se cargó por error o al que no le llegó el acto se puede descartar, con un motivo de una lista. El que ya tiene su acto no. La lista de pendientes separa los que esperan el acto de los que ya no se pueden aprobar. Si un horario no respeta la vía, el rechazo dice el día real en que deja de cumplir. Un cambio que cruza la medianoche ya no toca un día que empezó. Un recorrido puede pasar por hasta 15 ramales. A quien está limitado a unos ramales, si lo que impide el cambio está en otros, se le dice solo que ese número no está disponible, o que ese horario ya no se puede cambiar, y a quién consultar. Si un horario de pasajeros todavía se puede aprobar, el tren no pasa a otro tipo hasta que alguien lo descarte. Todavía no se usa: las rutas se conectan en otra tarea. Cambiaron asserts de cuatro tests de tareas anteriores: por la ruta nueva, por el dato del descarte, porque uno exigía el día equivocado y porque la lista de textos escritos suma el motivo.
- **Por qué es sensible:** Un tren de pasajeros cargado como carga circula sin la aprobación de la autoridad concedente. De estos horarios depende la seguridad de la circulación. La base suma dos tablas con sus permisos, una con un texto que puede nombrar a una persona (Ley 25.326), y cambia los controles que impiden dos horarios del mismo tren.
- **Qué mirar:** **Un tren de pasajeros cargado como carga, desde cero o por una corrección, circula sin el acto que lo aprueba, y el sistema no puede detectarlo solo.** Para la corrección alcanza una persona, sin que otra confirme: así lo decidió la sesión de revisión. Lo que queda es el motivo escrito, la auditoría y el historial. ¿Alcanza? La CNRT ve que hay un motivo y no lo puede leer: ¿está bien? ¿Está bien que no se pueda descartar un horario ya aprobado que todavía no empezó? ¿Alcanzan los tres motivos del descarte: rechazada, cargada por error y sin acto a tiempo? ¿Algún tren pasa por más de 15 ramales? Quien está limitado a unos ramales igual puede deducir que el número está tomado y, probando fechas, desde qué día queda libre: ¿es aceptable? Si el reloj del sistema se aparta más de cinco minutos del de la base, no se guarda ningún cambio hasta corregirlo. Interpretación: validar con el asesor.
- **Si está mal:** Nada se borra ni se reescribe. Un tipo mal corregido se corrige igual, con otra alta. Un motivo mal escrito no se cambia. Un descarte no se deshace: se carga el horario otra vez y se aprueba. El tope de ramales es un número en el código. Ningún otro módulo usa todavía los surcos.
