---
id: T1-528
titulo: Red: el nombre de una estación dada de baja se puede volver a usar
etapa: 1
modulo: plataforma/red
estado: hecha
depende: [T1-514]
requisitos: [REQ-RED-012]
requiere_humano: true
---

## Objetivo

Una estación mal cargada se puede dar de baja antes del acta ([T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md)), pero su nombre queda ocupado: `red.estaciones` es única por ramal y nombre. Si se sacó por error, o estaba en otro km, no se puede volver a cargar con su nombre verdadero. **No es condición de la primera toma de posesión, salvo que se haya sacado una estación que sí existe:** en ese caso va antes de registrar el acta.

## Criterio de aceptación

- `plataforma/red` ofrece, para usar dentro de la transacción de quien da de baja, una forma de dejar libre el nombre. La estación sigue guardada con el nombre con que se cargó: no se borra ni se le cambia.
- Dos estaciones que valen no pueden tener el mismo nombre en un ramal, tampoco en carrera: lo sigue impidiendo la base.
- La migración es nueva, vale con datos ya cargados y no cambia ninguna fila. La nota lista quién lee `red.estaciones` por nombre y qué pasa con dos filas iguales.
- `crm_app` no gana más permisos que los necesarios. Los asserts existentes no se aflojan. `pnpm verificar` en verde.
- No cambia `modulos/red-ferroviaria`: lo usa [T1-530](T1-530-red-ferroviaria-cargar-la-estacion-bien-y-pedir-un-acto-que-no-este-en-blanco.md).

## Fuentes

- Contrato 5.4.2 y 9.6.7; [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1; REQ-RED-012.

## Notas

- Prioridad media. Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión en la PR #540, 2026-12-25.
- **Plan seguido:** migración `0006`; `liberarNombreDeEstacion` en `src/escritura.ts`; el filtro en el alta, en las tres funciones que cambian una estación y en `tramoEntre`; tests en `src/liberacion.test.ts`, con `crm_app`, y de la migración en `src/migraciones.test.ts`.
- **Qué se hizo:**
  - `liberarNombreDeEstacion(trx, { estacion, motivo, actor }, auditar)` deja que otra estación del ramal use el nombre, y devuelve `{ ramal, nombre }`. Pide el motivo y lo audita en la misma transacción (`liberar-nombre`, recurso `red.estacion/<id>`), como `corregirNombre`. Es la forma más simple que cumple lo pedido: ni la baja ni el alta liberan nada solas.
  - La estación sigue guardada con su nombre y su km, marcada con `nombre_liberado`. No tiene vuelta atrás. Desde ahí ya no cuenta para `plataforma/red`: no sale en `tramoEntre`, y corregirle el nombre, cambiarle el km o darla de baja responde 404.
  - La base: la restricción única por ramal y nombre pasa a un índice único que mira solo las no marcadas; un trigger impide desmarcar, cambiarle el nombre a una marcada y cargar una ya marcada. La `0006` no reescribe ninguna fila (el test compara `xmin` y `ctid` antes y después) y no libera ningún nombre.
  - `crm_app` gana un solo permiso: `update` de la columna `nombre_liberado`. Su `insert` ya era de la tabla entera y alcanza a la columna nueva; por eso el trigger rechaza la que nace marcada.
- **No hace falta un ADR nuevo:** el 0009 §1 ya pone el nombre en `plataforma/red` y las escrituras en la transacción de quien llama; pasar `auditar` es lo que ya hace `corregirNombre` (T1-401).
- **Lo que este paquete no puede controlar:** si la estación está dada de baja, porque esa tabla es de `red-ferroviaria`. Si quien llama libera el nombre de una que vale, quedan dos con el mismo nombre para el módulo. Lo comprueba [T1-530](T1-530-red-ferroviaria-cargar-la-estacion-bien-y-pedir-un-acto-que-no-este-en-blanco.md) antes de liberar; la baja no se borra, así que con los candados puestos no cambia después. Hoy ninguna ruta llama a la función.
- **Cómo la usa T1-530,** en una sola transacción:
  1. Los candados, en el orden que ya toman la baja y las correcciones: el del acta de la línea, el de las importaciones de la línea (los dos los toma `cargar`), el del elemento (`candadoDelElemento("estacion", id)`) y recién ahí la fila de `red.estaciones`, que bloquea `liberarNombreDeEstacion`, y el alta.
  2. Quien repone nombra la baja que corrige, con su motivo. La ruta comprueba, ya con los candados, que esa estación es del ramal y está dada de baja (`estaDadoDeBaja`).
  3. Si la que se carga lleva el nombre de esa baja, llama a `liberarNombreDeEstacion`; si lleva otro, no libera nada. Si ya estaba liberado (`nombre_liberado`), va directo al alta y el índice decide.
  4. `registrarEstacion` y lo demás del alta.
  - **Dos reposiciones a la vez** de la misma línea se ordenan en el candado del acta. Sin él tampoco quedan dos: la segunda espera la fila y responde 409, y si la primera se revierte, entra. Dos que se cruzaran los nombres (una libera A y carga B, la otra al revés) sí se podrían trabar sin el candado de la línea, y PostgreSQL cortaría una: por eso se toma siempre primero.
  - **Repetir la carga original, sin nombrar ninguna baja, tiene que seguir dando 409.** El alta de `red-ferroviaria` (`src/aplicacion/puntos.ts`) busca por ramal y nombre la que está dada de baja: esa búsqueda no tiene que filtrar las liberadas, porque si la que la reemplaza lleva otro nombre es lo único que reconoce a la mal cargada. Sí tiene que elegir primero la que vale (`order by nombre_liberado`), para que el mensaje nombre a esa.
- **Quién lee `red.estaciones` por nombre, y qué pasa con dos filas iguales** (una liberada y otra que vale). Hasta que T1-530 llame a la función no hay ninguna liberada:
  - `plataforma/red`: `registrarEstacion` mira solo las no liberadas; `corregirNombre` busca por id y el índice le impide el nombre de una que vale, no el de una liberada; `tramoEntre` lee por km y no trae las liberadas. Desde `0006` nada de acá devuelve dos.
  - `red-ferroviaria`, por nombre: el alta (`puntos.ts`) es **la única que toma la primera de las que encuentra, sin orden**. Con dos filas responde 409 en los dos casos, pero el mensaje puede nombrar a la mal cargada: lo ajusta T1-530. El anexo 2 (`anexo2.ts`) aparta las dadas de baja y busca la posición entre las que valen; una dada de baja solo cuenta si ninguna que vale se llama así, y ahí el informe nombra a la primera. Los nombres anteriores (`nombresAnteriores.ts`) comparan los de antes de una corrección, y prefieren la que vale.
  - `red-ferroviaria`, por id o por km, que muestran el nombre sin buscar por él: red a una fecha, ficha, cercanas, calibración, correcciones, bajas, huella del acta e inventario. Todas descartan las dadas de baja, y la baja y la lista de bajas van por id.
  - Los contratos: `estacionesCercanas` y la ficha del puerto `ConsultasDeRed` salen de esas lecturas. El evento `punto-registrado` lleva el id. Ninguno cambia.
  - Bienes, sucesos, ambiente, peaje, `apps/api`, `apps/worker` y la web no leen `red.estaciones`: le preguntan al módulo. `apps/datos-de-prueba` busca por nombre en la ficha, que trae solo las que valen.
  - Los índices: `estaciones_ramal_nombre_key` deja de existir y nadie lo nombraba, ni hay un `on conflict` sobre esas columnas. Buscar por ramal y nombre sin el filtro ya no usa índice.
  - La exportación completa toma las tablas y columnas del catálogo de la base: salen las dos filas, con la columna que las distingue.
- **Qué queda sin cubrir:**
  - Una estación que existió y se cerró con fecha no libera su nombre (409): sigue contando para los días de antes y `tramoEntre` la perdería. T1-514 tampoco la da de baja. Si una carga y ese cierre corren a la vez, la función sola no los ordena: hoy ninguna ruta cierra una estación con fecha.
  - `modulos/red-ferroviaria/SPEC.md` todavía dice que el nombre es único en el ramal y que el de una dada de baja sigue ocupado. Lo segundo es cierto hasta T1-530, que lo actualiza.
- **Asserts que cambian en tests existentes,** ninguno más débil:
  - `src/permisos.test.ts`, «en red.estaciones se cambia el nombre y ninguna otra columna…»: exigía las columnas `id`, `ramal` y `nombre`; exige las mismas más `nombre_liberado`. Sigue exigiendo que `id` y `ramal` no se puedan cambiar.
  - `src/permisos.test.ts`, «las únicas columnas de red que crm_app puede cambiar…»: exigía seis; exige las mismas más `estaciones.nombre_liberado`. Los dos títulos se ajustaron.
  - `src/migraciones.test.ts`, el de la `0002`: ningún assert cambió, pero ahora aplica las migraciones que siguen antes de leer, porque `tramoEntre` necesita la columna nueva.
- **Verificación, por separado y con dos procesos:** lint, tipos, límites y trazabilidad en verde; `modulos/red-ferroviaria` (124 archivos, 1233 tests); `apps/api`, `apps/worker`, `apps/datos-de-prueba`, bienes, sucesos, ambiente, peaje, exportación, `plataforma/db` y `plataforma/red` (326 archivos, 5772 tests). No se corrió `pnpm verificar` de una vez ni la cobertura: quedan para el CI. Sin pantallas, así que no hubo Playwright.
- **Tests vistos en rojo:** los de `liberacion.test.ts` y el de la `0006` se escribieron antes que el código, y 14 de 15 fallaron; el otro (el mismo nombre en dos ramales) comprueba algo que ya valía. Después se rompieron a propósito 12 reglas, de a una, y las 12 hicieron fallar algún test.
- **Revisión:** la hizo quien escribió el código, con las listas de los revisores de código y de seguridad, porque no había forma de lanzar revisores aparte. Falta la independiente.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Hasta ahora, el nombre de una estación quedaba ocupado para siempre en su ramal, aunque la estación se hubiera cargado por error. Ahora el sistema tiene cómo dejarlo libre para volver a cargarla bien, con un motivo y con registro de quién lo pidió. La estación mal cargada no se borra ni cambia de nombre: queda marcada, y la marca no se puede sacar. La base sigue impidiendo que dos estaciones no marcadas de un ramal se llamen igual. Todavía ninguna pantalla ni ruta lo usa: eso es de la tarea T1-530. Para esto cambió una restricción de la base, y la aplicación ganó un permiso: poner esa marca. En dos controles de tests que ya estaban, en `permisos.test.ts`, la lista exacta de columnas que hay y que la aplicación puede cambiar ahora incluye la marca; lo demás que exigían sigue igual.
- **Por qué es sensible:** El acta congela las estaciones que hay ese día (contrato 5.4.2 y 9.6.7). Este paso decide si una estación que se sacó por error puede volver con su nombre verdadero antes de esa fecha, y cambia una restricción y un permiso de la base.
- **Qué mirar:** Liberar un nombre no tiene vuelta atrás, y solo pide un motivo escrito y que quede quién lo hizo, sin un segundo usuario que lo apruebe. ¿Alcanza con eso, antes del acta?
- **Si está mal:** Si T1-530 liberara el nombre de una estación que sí vale, podrían quedar dos con el mismo nombre en un ramal y el inventario del acta las contaría a las dos. Por eso tiene que comprobar antes que la estación está dada de baja. Si el nombre no se pudiera liberar, una estación sacada por error solo volvería con otro nombre, y así la congelaría el acta.
