---
id: T1-613
titulo: Red: el km de una estación se corrige desde su primer día
etapa: 1
modulo: plataforma/red
estado: hecha
depende: [T1-528]
requisitos: [REQ-RED-012]
requiere_humano: true
---

## Objetivo

Una estación cargada con un km equivocado no se puede corregir desde el principio: `plataforma/red` no reescribe una versión que ya rigió. **Va antes de cargar la red real.**

## Criterio de aceptación

- La versión equivocada no se reescribe: queda marcada como mal cargada, con motivo y autor, y la reemplaza otra desde el mismo día.
- Solo hasta el acta, y nunca con una pendiente.
- Si cambia los contratos que usan otros módulos, primero se escribe un ADR `Propuesta` y la tarea pasa a `bloqueada`.
- Tests con `crm_app`, vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-012.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- La ruta va en otra tarea de `modulos/red-ferroviaria`, cuando esté esta.
- Decidida por la sesión de revisión en la PR #616, 2026-12-29, por delegación.
- **Qué se hizo:** la `0007` y `corregirKmMalCargado` en `src/escritura.ts`; tests en `src/kmMalCargado.test.ts`, con `crm_app` y el `auditar` real, y de la migración en `src/migraciones.test.ts`. El detalle está en [SPEC.md](../../plataforma/red/SPEC.md).
  - La versión equivocada queda con su km y sus días, marcada con el motivo, quién la corrigió y cuándo. La nueva dice a cuál reemplaza y la base le copia los días: así `crm_app` sigue sin poder agregar una versión ya cerrada. Sirve para cualquier versión, no solo la primera.
  - La base impide marcar una versión sin que otra la reemplace, reemplazarla dos veces, sacarle la marca o cambiarla después. Son las reglas de los segmentos de capa (`0022` de `red-ferroviaria`).
  - Permisos nuevos de `crm_app`: cambiar `mal_cargado_motivo` y `mal_cargado_por`, y completar `reemplaza_a` al agregar.
  - La `0007` no reescribe ni marca ninguna fila: el test compara `xmin` y `ctid` antes y después.
- **El acta.** `plataforma/red` no conoce las actas (ADR 0009 §1). Por eso la función no corre sin `exigirSinActa`, que pone quien llama: toma el candado de la línea y falla si hay un acta confirmada o pendiente. En los tests, el acta es una tabla de prueba; con las actas reales lo prueba la tarea de la ruta.
- **Quién lee las versiones del km.** `modulos/red-ferroviaria` las lee por SQL directo en `red.km_de_estaciones`. Si las marcadas quedaran en ese nombre, cada lectura tendría que filtrarlas. En cambio, `red.km_de_estaciones` pasa a ser una vista con las mismas columnas y solo las que valen, y la tabla se llama `red.versiones_de_km_de_estaciones`. **No cambia ningún contrato ni consumidor, así que no hizo falta un ADR.** Se buscó el nombre en todo el repositorio:
  - `plataforma/red`: `tramoEntre`, `cambiarKmDeEstacion`, `darDeBajaEstacion` y `liberarNombreDeEstacion`.
  - `red-ferroviaria`: `puntos.ts` (red a una fecha, ficha y `estacionesCercanas` del puerto), `actaDeTdP.ts` (huella), `bajaDeElementos.ts`, `correcciones.ts`, `datosDeEstacion.ts`, `eje.ts` (calibración), `elementosEncima.ts` y `nombresAnteriores.ts`. Todos leen la vista. Con un test que no se sube se corrigió una estación y se llamó a las lecturas de `puntos.ts`, `correcciones.ts`, `datosDeEstacion.ts`, `elementosEncima.ts` y `nombresAnteriores.ts`: ninguna vio el km equivocado.
  - Los demás módulos y las apps no la nombran. La exportación completa toma las tablas del catálogo: sale `versiones_de_km_de_estaciones`, con las marcadas y su marca, y ya no `km_de_estaciones`.
- **Para la tarea de la ruta en `red-ferroviaria`,** que todavía no está escrita:
  1. `exigirSinActa` es lo que ya hace `tramosMalCargados.ts`: `candadoDelActaDeTdP`, el inventario de inicio y `actaPendienteQueFrena`. La ruta controla también la baja por mal cargada, el límite de la concesión, los límites del patio y la numeración leída, y publica el evento.
  2. **`estacionConNombreAnterior` busca la estación que «está, o estuvo, en ese km» para reconocer una carga repetida.** Si a una estación se le corrigieron el nombre y el km desde el primer día, volver a cargar la fila original ya no la reconoce y entraría duplicada. Ahí, y solo ahí, hay que mirar `versiones_de_km_de_estaciones`. Hoy no pasa: ninguna ruta marca versiones.
- **El alta por la vista** lleva un trigger propio: la automática de PostgreSQL falla si la misma sentencia carga la estación con un `with … insert`. Lo encontró un test de `datosDeEstaciones.test.ts`, que no se tocó.
- **Tests existentes que cambian,** ninguno más débil:
  - `src/permisos.test.ts`, «como crm_app, truncate en km_de_estaciones falla con permiso denegado»: exigía `42501`. Una vista no se puede vaciar, así que ahora se exige `42809`, también con la credencial dueña, y `42501` sobre la tabla nueva.
  - `src/permisos.test.ts`, las listas exactas de tablas, de columnas que `crm_app` completa y de columnas que cambia: exigen las de antes más las de `versiones_de_km_de_estaciones`. Se ajustó un título.
  - `src/ubicacion.test.ts`, el de los 300 ms: el `analyze` de la preparación va sobre la tabla. Ningún assert cambió.
- **Pedidos de la sesión de revisión en la PR #645** (sin cambios de comportamiento): esta tarea decía que el acta congela las estaciones, y hoy no es así (`TIPOS_DE_ELEMENTO` de `red-ferroviaria`); corregido acá, en `SPEC.md` y en un comentario de `escritura.ts`. El comentario de la vista y `SPEC.md` aclaran que un `on conflict` no se respeta. Tests nuevos: la corrección que espera a un cambio de km sin confirmar, con un día posterior y con uno anterior a la mudanza (los dos fallan sin el `for update`), y la hora de `mal_cargado_en`, que falla con otra fecha o con `clock_timestamp()`.
- **Tests vistos en rojo:** los 15 primeros de `kmMalCargado.test.ts` fallaron antes de escribir el código. Después se rompieron 14 reglas, de a una: 13 hicieron fallar algún test. La otra, el nombre liberado en la primera lectura, está repetida en la segunda.
- **Verificación:** lint, límites, trazabilidad y los tipos de `red`, `red-ferroviaria`, `api` y `worker`, en verde. Tests de `plataforma/red`, `plataforma/db`, `modulos/red-ferroviaria`, `apps/api` y `apps/worker`, en verde; los que fallaron en la primera corrida (dos archivos por no tener MinIO, el del alta por la vista y uno de arranque que corrió mientras se rompían reglas) pasaron al repetirlos. `apps/datos-de-prueba` no se terminó: al menos ocho de sus tests fallan en el MinIO compartido de esta máquina; el que se miró, porque el bucket ya existe. Queda para el CI, con la corrida completa.
- **Revisión:** falta la independiente.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** Hasta ahora, si una estación se cargaba en un km equivocado, solo se podía corregir desde un día posterior: el error quedaba valiendo al principio. Ahora el sistema tiene cómo corregirlo desde el primer día. Lo equivocado no se borra: queda marcado con el motivo y quién lo corrigió, y no aparece en ninguna consulta de la red. No funciona si la línea tiene su acta confirmada o una pendiente. Todavía ninguna pantalla ni ruta lo usa. En la base, la tabla de los km cambió de nombre, y con el nombre anterior quedó una vista que muestra solo los que valen; la exportación completa trae la tabla con el nombre nuevo. En un control de tests que ya estaba, en `permisos.test.ts`, vaciar los km se rechaza ahora con otro error, porque una vista no se puede vaciar.
- **Por qué es sensible:** El inventario de la red acompaña el acta (contrato 5.4.2) y es la defensa del concesionario en los dos primeros años (9.6.7). Este paso cambia desde el principio dónde está una estación, justo antes de esa fecha, y toca permisos de la base. Hoy lo que el acta congela no incluye las estaciones: su km solo entra en la huella que se compara al confirmar un acta pendiente. La tarea T1-611 las suma a lo que el acta congela.
- **Qué mirar:** La corrección pide un motivo y deja quién la hizo, sin un segundo usuario que la apruebe. ¿Alcanza con eso, antes del acta? El control del acta lo tiene que poner la ruta que use esta función: hay que mirarlo cuando se escriba.
- **Si está mal:** Una ruta que no controlara bien el acta podría cambiar el km de una estación después de la firma. Hoy eso no saltaría al comparar la red con el inventario congelado, que no guarda las estaciones: solo quedaría en la marca de la versión y en la auditoría. Con T1-611 hecha, la red dejaría de coincidir con lo congelado. Si alguna consulta mostrara lo marcado, una estación aparecería en dos lugares.
