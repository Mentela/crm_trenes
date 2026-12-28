---
id: T1-514
titulo: Red ferroviaria: prioridad alta: dar de baja una estación, un paso, una obra o una capa mal cargados antes del acta
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-497]
requisitos: [REQ-RED-004, REQ-RED-007]
requiere_humano: true
---

## Objetivo

Un tramo incorporado por error se puede sacar antes del Acta de TdP ([T1-497](T1-497-red-ferroviaria-prioridad-alta-sacar-un-tramo-mal-incorporado-y-corregir-una-fila-mal-cargada.md)), pero no si tiene encima una estación, un paso a nivel, una obra de arte o un segmento de una capa de la vía. Si esos elementos también se cargaron por error, o están en km que no son de la concesión, no hay ruta para darlos de baja. Quedan dos salidas malas: el tramo que sobra no se saca, o alguien le inventa un km al elemento para destrabarlo. Lo que quede mal lo congela el acta como línea de base. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Rutas de la carga inicial para dar de baja, con motivo, una estación, un paso a nivel, una obra de arte o un segmento de capa que se cargó por error o está en km que no son de la concesión. La baja de un segmento vale para las seis capas, también la intervención y el régimen, que hoy no tienen ruta de corrección.
- No se borra nada: queda con el motivo y quién lo pidió, y no cuenta a ninguna fecha. Repetir la importación no lo trae de vuelta, y el informe lo dice.
- Con un acta registrada o pendiente en la línea, 409.
- El elemento y el tramo que lo sostiene no quedan trabados uno con el otro: se dan de baja en el mismo pedido, o primero el elemento.
- Un elemento con un acto del Concedente, o del que dependen otros registros, no se da de baja en silencio: 409 y dice qué lo impide.
- Una lectura muestra por línea los tramos, los límites y los elementos dados de baja y las filas corregidas, con motivo, fecha y quién lo hizo, para que quien confirma el acta los vea antes de confirmar. El motivo y el autor los ve solo el rol `concesionario`.
- Escribe solo el rol `concesionario`, con alcance sobre el ramal. Auditoría y outbox en la misma transacción.
- **De paso, dos errores 500 de las lecturas, que ya estaban** (revisión de las PR #534 y #535): `GET /red/tramos` con un cursor armado a mano que lleva U+0000 en el ramal (`src/aplicacion/lecturas.ts`) responde 400, como los demás cursores inválidos; y una fecha del año 0000, que `esFechaCivil` (`src/dominio/vigencia.ts`) acepta y PostgreSQL no, responde 400 en todas las lecturas a una fecha. Cada uno con su test.
- Tests por ruta atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 5.4.2 y 9.6.7; REQ-RED-004 y REQ-RED-007.

## Notas

- **Sensible, prioridad alta:** decide qué red congela el acta.
- No es la baja de un paso que existió y se cerró: esa va por acto, en [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md). Un responsable cargado por error va en [T1-422](T1-422-red-ferroviaria-rutas-de-la-situacion-los-responsables-el-eje-y-las-acciones-legales.md).
- Si no entra en una PR, se frena y se propone cómo partirla.
- Pedida por la sesión de revisión en la PR #527, 2026-12-25. En la PR #530 sumó las seis capas: un segmento de intervención o de régimen que cruza un hueco entre tramos no deja correr el tramo, y hoy no hay cómo sacarlo.
- **Tamaño, estimado antes de escribir código:** entre 2300 y 2600 líneas con tests y documentación. Entra en una PR: T1-497 llevó 2659 y T1-444, 3732. Los cuatro tipos comparten un solo caso de uso, y partirlo dejaba un tramo que se saca con unos elementos y no con otros.
- **Plan seguido:** migración `0028`; reglas en `src/dominio/bajaDeElementos.ts`; caso de uso en `src/aplicacion/bajaDeElementos.ts`; el filtro de las lecturas en `src/aplicacion/dadosDeBaja.ts`; la lectura en `src/aplicacion/bajasYCorrecciones.ts`; tests por ruta en `src/http/elementosMalCargados.test.ts` y de la migración en `src/db/bajaDeElementos.test.ts`.
- **Qué se hizo:**
  - `POST /red/carga-inicial/bajas-de-estaciones`, `bajas-de-pasos-a-nivel`, `bajas-de-obras-de-arte` y `bajas-de-segmentos-de-capa` (las seis capas), con motivo. El elemento queda en la base como se cargó, con quién lo sacó y por qué, y no cuenta a ninguna fecha.
  - `GET /red/bajas-y-correcciones?linea`: tramos, límites y elementos dados de baja y filas corregidas, con lo que decía cada fila. El motivo y el autor salen solo para el rol `concesionario`.
  - Los dos errores 500: el cursor de `GET /red/tramos` con U+0000 y el año 0000 responden 400.
- **Primero sale el elemento y después el tramo.** La baja no mira los tramos, así que nunca se traban.
- **La baja va en una tabla aparte** porque la base no deja cambiar la fila de una obra, de un paso solo admite la fecha de su cierre (`0011`), y la de una estación es de `plataforma/red`, que no se tocó. Las versiones de un segmento además quedan marcadas, y sus km libres.
- **Lecturas que dejan de contarlo.** Todas las del módulo que leen estos elementos, revisadas una por una:
  - Estaciones: `leerPuntos` (red a una fecha, ficha, estaciones cercanas, bienes por el puerto, inventario del acta, lo que un tramo tiene encima y lo que queda fuera de los tramos), calibración del eje, nombres anteriores, anexo 2, correcciones de nombre y de km, vínculo de un activo.
  - Pasos: `pasosConSusDatos` (listados, ficha, sin dato, tablero por provincia, cierre de un cruce irregular, señales), `inicioDelPaso`, versiones, historia, condiciones legales, exposición por pasos no autorizados, autoridad vial y su reclamo, datos fijos, pasos repetidos, importación, tablero de la carga, correcciones, vínculo de un activo. El puerto (`pasoANivel`) lo devuelve con `vigente: false` a toda fecha: así sucesos distingue un paso que no vale de un id que no existe.
  - Obras: `obrasConSusDatos` (listados, ficha, sin dato, inventario del acta), calificaciones, importación, obras repetidas, tablero de la carga, correcciones, vínculo de un activo.
  - Segmentos: `leerSegmentos` ya dejaba afuera las versiones reemplazadas (capas, clase de vía, huecos, sin dato, ficha, inventario del acta); importaciones del anexo III y de los activos lineales; corregir, cambiar y partir.
  - De todos: `diasQueCambian` y `enLaVia` (correr y sacar un tramo, T1-507 y T1-508), el aviso `fueraDeTramo` y la huella del Acta de TdP.
  - Quedan igual a propósito: `loQueRegiaEn`, que decide si hace falta un acto (sacar un valor menor no deja subirlo sin él), y la exportación completa, que lleva la tabla nueva entera porque toma las tablas del catálogo de la base. Las conformidades y las discrepancias existen recién con el acta, cuando ya no hay bajas. Bienes, sucesos, ambiente, `apps/api`, `apps/worker` y `apps/datos-de-prueba` leen la red por este módulo.
- **Decisiones tomadas, por lo conservador:**
  - **Un segmento con la Clase de Vía exigida pide el acto de la AC y su fecha**, aunque el error sea de la planilla. Es la regla que ya regía para corregirla (`0022`, contrato 9.6.7), y alcanza a la mayoría de los segmentos de clase, porque el anexo III casi siempre imprime la exigida. **No hace falta conseguir un acto nuevo:** contrato 9.2.1.1 obliga a mantener la clase del anexo III y REQ-RED-009 pide que la exigida no se edite sin un acto; corregir la planilla para que diga lo que dice el anexo no cambia la clase exigida. El acto que se cita es el que aprobó el pliego, con la página y la fila del anexo III, y su fecha. Si se quiere otra clase que la del anexo, ahí sí hace falta un acto de la AC. «Interpretación: validar con el asesor». Las otras cinco capas salen solo con el motivo.
  - El segmento que se vuelve a cargar con acto queda con acto: si tiene otro error se corrige con acto, pero ya no se da de baja.
  - Lo que tiene un cambio con acto no sale, tampoco la parte de un segmento que se corrió con el acto que corrió su tramo. Si ese corrimiento partió el segmento, la parte que quedó en su km no cambió por el acto y sí sale con el motivo. Una parte arrastra los actos que tenía el segmento del que nació, y los de toda la cadena, hasta que se partió: sin eso, el resultado dependía del orden de los cortes. La base no lo controla: lo hace el caso de uso.
  - En el anexo 2, el nombre de hoy de una estación dada de baja va antes que el nombre anterior de una que vale. Si las dos se llamaban así antes y ninguna se llama así hoy, la fila sigue yendo a la que vale, observada con `nombre-anterior`.
  - Un paso o una obra que se carga en el km de uno dado de baja entra, y la fila sale observada con su id. Se mira el lugar y no el nombre ni el tipo, que pueden ser lo que estaba mal.
  - Una condición legal frena la baja del paso. Si también se cargó mal, primero se corrige a «sin dato» con la ruta que ya existe.
  - Lo que ya no vale responde 404 si alguien lo nombra; repetir la baja, 409.
- **Qué queda sin cubrir:**
  - No hay ruta que deshaga una baja. Un paso o una obra se vuelven a cargar desde otra página y fila de la planilla; un segmento de clase, velocidad, carga por eje o superestructura, por `segmentos-de-capa`. Esa ruta no acepta las otras dos: la intervención vuelve solo con otra página y fila del anexo III, con vacías las celdas de las capas que siguen vigentes, y **el régimen no tiene ninguna ruta que lo cargue**.
  - **El nombre de una estación dada de baja sigue ocupado en su ramal** y cargar otra igual responde 409, porque `red.estaciones` es única por ramal y nombre. Liberarlo exige tocar `plataforma/red`: se propone como tarea aparte. Si se le había corregido el nombre, el anterior tampoco se puede volver a cargar en el mismo km (409), y el anexo 2 que la nombra como antes informa `dado-de-baja`; en otro km sí se puede.
  - Si dos filas del mismo archivo chocan y se da de baja la primera, la segunda sigue rechazada por `duplicado` hasta sacar la primera del archivo.
  - Una fila del anexo 2 que ya le dio posición a una estación dada de baja no se la da a la que la reemplaza: sale con `dado-de-baja`. `coordenadas_de_puntos` admite una sola vez cada página y fila (`0009`), y cambiarlo pide otra migración y revisar la huella del acta. Mientras tanto la posición entra con otra página y fila.
  - El acto en blanco lo frena la `0028` en la baja. En los demás cambios de la red (`0022`, `0023`) la base lo sigue admitiendo si hay un fundamento; va en otra tarea.
  - No se ve lo que otros módulos guardan con el id. Hoy es uno solo: el cierre de un cruce irregular, en sucesos, puede nombrar el paso. Bienes no guarda el id de ninguna estación, paso, obra ni segmento: ubica por ramal y km y guarda el del tramo. El evento `red-ferroviaria.elemento-dado-de-baja` lo avisa y todavía no lo consume nadie.
  - Un activo vinculado frena la baja y no hay ruta para darlo de baja.
  - El motivo queda en texto claro en `cambios` y en la auditoría, como los demás (T1-500). La ayuda de las rutas pide no escribir nombres ni datos de personas.
  - No hay pantalla. En la web solo se agregó el texto del motivo `dado-de-baja` del informe de carga.
- **Asserts que cambian en tests existentes:** tres, ninguno más débil.
  - `src/http/cargaInicial.test.ts`, «el OpenAPI documenta cada ruta que escribe»: exigía la lista exacta de rutas que escriben; exige la misma más las cuatro nuevas.
  - `src/http/rutas.test.ts`, «cada ruta del módulo aparece con su resumen…»: exigía la lista exacta de lecturas; exige la misma más `/red/bajas-y-correcciones`.
  - `src/http/correrCapasDeUnTramo.test.ts`, el segmento de intervención que cruza un hueco: exigía que el error dijera «Uno de intervención o de régimen todavía no se puede corregir ni dar de baja»; exige que diga que no se corrige y se da de baja.
- **Verificación, por separado y con dos procesos:** lint, tipos, límites y trazabilidad en verde; `modulos/red-ferroviaria` completo (124 archivos, 1233 tests), también después de la segunda ronda de la revisión. Antes de esa ronda, `apps/api`, `apps/worker`, `apps/datos-de-prueba`, bienes, sucesos, ambiente y `plataforma/red` (287 archivos, 5257 tests); `red.spec.ts` de Playwright (20). No se corrieron los demás módulos ni la cobertura: quedan para el CI.
- **Reglas rotas a propósito:** 31, de a una. 23 hicieron fallar un test. Para otras dos (la calibración y vincular un activo a la vez que la baja) se agregó el que faltaba. Otras dos (el 404 al corregir el nombre o el km de una estación, ya con el candado) no se cubren con el control de `ubicarEstacion`, como decía esta nota: sin ellas, una corrección que esperaba a la baja escribía sobre la estación dada de baja. Cada una tiene ahora su test de la carrera, que falla si se quita. También lo tiene el alcance sobre el ramal anterior de una fila corregida, que no se había probado. Las otras cuatro no cambian ningún resultado, porque otra regla ya lo cubre: el aviso de la importación, los días que se miran, las versiones de la autoridad vial y la huella del acta.
- **Orden de los tests:** buena parte del código se escribió antes que sus tests, así que el rojo previo no prueba cada regla; por eso se rompieron a propósito.
- **Revisión:** la hizo quien escribió el código, con las listas de los revisores de código y de seguridad, porque no había forma de lanzar revisores aparte. La independiente de la PR #540 encontró que una estación renombrada y después dada de baja volvía a entrar al repetir la carga original; se corrigió, con un test que falló antes. En la segunda ronda encontró otras tres fallas (la posición del anexo 2 que iba a otra estación, la parte de un segmento con acto que salía solo con el motivo según el orden de los cortes, y el paso o la obra que volvía por otro archivo sin aviso), dos reglas sin test y el acto en blanco: todo corregido, y las tres fallas y el acto en blanco con tests vistos en rojo antes.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Antes del Acta de Toma de Posesión, el concesionario puede dar de baja una estación, un paso a nivel, una obra de arte o un dato de la vía (clase, velocidad, carga por eje, intervención, régimen o superestructura) que se cargó por error, siempre con motivo. Nada se borra y queda quién lo hizo. Con un acta registrada, aunque falte confirmarla, el sistema no lo permite. Tampoco si el elemento tiene un acto, una condición legal, una inspección u otro registro de la red ferroviaria que dependa de él. Lo que guardan otras partes del sistema no se controla: si el cierre de un cruce irregular, en sucesos, nombra un paso a nivel, el paso se da de baja sin aviso y ese cierre lo sigue nombrando. Si el mismo paso u obra vuelve por otro archivo, entra y el informe avisa que ahí se dio de baja uno. Un listado por línea muestra todo lo que se sacó y lo que se corrigió. En tests que ya estaban cambiaron tres controles: `cargaInicial.test.ts` y `rutas.test.ts` exigían la lista exacta de rutas y ahora exigen la misma más las nuevas; `correrCapasDeUnTramo.test.ts` exigía que el error dijera que un dato de intervención o de régimen no se podía dar de baja, y ahora que diga que sí.
- **Por qué es sensible:** El acta congela la red que hay ese día (contrato 5.4.2 y 9.6.7). Estas rutas cambian qué tiene esa red, y también lo que el sistema responde sobre fechas pasadas.
- **Qué mirar:** Un tramo con la Clase de Vía exigida mal cargada se saca citando un acto y su fecha. Si el error es de nuestra planilla no hace falta un acto nuevo: el contrato 9.2.1.1 obliga a mantener la clase del anexo III, corregir la planilla para que diga lo mismo no la cambia, y se cita el acto que aprobó el pliego, con la página y la fila del anexo III. Para otra clase que la del anexo sí hace falta un acto de la Autoridad de Control. ¿Está bien ese criterio? Interpretación: validar con el asesor.
- **Si está mal:** Una estación, un paso o una obra que sí existe podría quedar fuera del inventario que congela el acta. Antes del acta se vuelve a cargar, aunque una estación necesita otro nombre (y tampoco sirve, en el mismo km, uno que haya tenido antes de una corrección). Lo que se vuelve a cargar con un acto queda con ese acto: si tiene otro error se corrige con acto, pero ya no se da de baja. Después del acta, lo congelado no se edita.
