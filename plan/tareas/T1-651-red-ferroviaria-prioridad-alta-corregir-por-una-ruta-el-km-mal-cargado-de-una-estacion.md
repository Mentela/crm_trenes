---
id: T1-651
titulo: Red ferroviaria: prioridad alta: corregir por una ruta el km mal cargado de una estación
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-613, T1-645]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

[T1-613](T1-613-red-el-km-de-una-estacion-se-corrige-desde-su-primer-dia.md) dejó en `@crm/red` la función que corrige el km de una estación desde su primer día (`corregirKmMalCargado`), pero nadie la usa: un km mal cargado todavía no se puede arreglar. **Va antes de la primera toma de posesión: con el acta confirmada ya no se puede.**

## Criterio de aceptación

Tests vistos en rojo antes.

- Una ruta corrige el km con un motivo obligatorio. Solo el concesionario con la línea en su alcance; una estación ajena y una inexistente dan la misma respuesta.
- **El acta:** toma el candado del acta de la línea y mira las actas reales. Con una confirmada o una pendiente responde 409 y no cambia nada. Test con las dos, y otro con la corrección y el registro del acta a la vez.
- El motivo pasa por los controles de textos admitidos del módulo. El evento de la corrección no lleva el motivo.
- **Repetir la carga original no duplica la estación** cuyo nombre y km se corrigieron: `estacionConNombreAnterior` la reconoce (test).
- La baja de estación del módulo, si espera a una corrección sin confirmar, no responde que la estación no existe (test). El mismo caso en `@crm/red` es de [T1-652](T1-652-red-la-baja-de-una-estacion-no-dice-que-no-existe-si-se-acaba-de-corregir-su-km.md).
- Las consultas, la ficha y la carga inicial muestran solo el km corregido. Si [T1-611](T1-611-red-ferroviaria-prioridad-alta-el-acta-congela-toda-la-red-recibida.md) ya está, el acta congela el km corregido y no el marcado (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-022; contrato 5.4.2 y 9.6.7
- `plataforma/red/src/escritura.ts` (`corregirKmMalCargado`) y `plataforma/red/SPEC.md`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión en la PR #645, 2026-12-30.
- **Qué se hizo:** `POST /red/carga-inicial/correcciones-de-km-de-estaciones` (`estacionId`, `km`, `motivo` y, si hace falta, `enFecha` y `numeracion`), en `src/aplicacion/kmMalCargadoDeEstacion.ts`. Tests en `src/http/kmMalCargadoDeEstacion.test.ts`, por la ruta y con `crm_app`. El detalle está en [SPEC.md](../../modulos/red-ferroviaria/SPEC.md), «Estaciones».
  - Va bajo `carga-inicial` porque, como `correcciones-de-filas` y las bajas, vale solo hasta el acta. Permisos, candados, motivo y textos admitidos son los de las demás correcciones; la doble respuesta para lo ajeno y lo que no existe es la de `datos-de-estaciones`.
  - `exigirSinActa` toma el candado del acta de la línea, busca el inventario congelado y después el acta pendiente. Es el único control del acta en esta ruta: sacarlo hace fallar los tests.
  - Con `vigenteDesde` responde 422: el pedido de `km-de-estaciones` mandado acá por error cambiaría todo el pasado.
- **El evento** es `red-ferroviaria.datos-de-estacion-corregidos`, con `caso` `mal-cargado` y los días en que regía el km equivocado. Ya tenía esa forma, así que el contrato no cambia y no hizo falta un ADR. No se publica `km-de-estacion-corregido`, que es «desde un día» y no dice hasta cuándo.
- **La baja que espera a una corrección:** el test deja la corrección sin confirmar, con el km ya marcado, y mira en la base que la baja espera a esa conexión. No hizo falta cambiar `darDeBajaEstacion`: lee el km después de tomar los candados.
- **Lo que queda limitado:**
  - Otra estación que de verdad se llame como antes se llamaba la corregida, y esté justo en el km equivocado, no se puede cargar: 409, que dice con cuál choca. Se carga con otro km y se corrige.
  - Una estación cargada por error del otro lado de un límite de la concesión no se corrige por acá (422 `cambio-de-extension`), igual que un paso o una obra. Antes del acta se da de baja el límite, se corrige el km y se vuelve a cargar el límite.
  - Un patio con el km y los límites mal lleva tres pedidos. El error los dice y un test los sigue.
  - `/red/bajas-y-correcciones`, que mira quien confirma el acta, no muestra estas correcciones, como tampoco las de un paso, una obra o los demás datos de una estación.
- **Lo que tiene que comprobar [T1-611](T1-611-red-ferroviaria-prioridad-alta-el-acta-congela-toda-la-red-recibida.md),** que todavía no está (hoy el acta no congela las estaciones; su km entra en la huella que se compara al confirmar):
  1. El acta congela el km corregido y no el marcado, leyendo `red.km_de_estaciones`, que no tiene los marcados.
  2. Lo anterior y el id de la corrección salen de `red.versiones_de_km_de_estaciones`: la fila marcada tiene el km equivocado, el motivo y el autor, y `reemplaza_a` la une con la nueva. Las corregidas varias veces forman una cadena. El cambio que registra el módulo es `estacion/<id>`, tipo `km-mal-cargado-de-estacion`.
  3. Con el acta confirmada, esta ruta sigue en 409 y lo congelado no cambia.
- **Mensajes que cambian:** el 422 de `datos-de-estaciones` y de un km que no se puede mover desde su primer día nombra la ruta nueva, y el 409 `acta-de-tdp-pendiente` menciona el km de una estación.
- **Test existente que cambia,** igual de exacto: `cargaInicial.test.ts`, «el OpenAPI documenta cada ruta que escribe con sus respuestas», exigía la lista exacta de rutas y exige la misma más `post /red/carga-inicial/correcciones-de-km-de-estaciones`. Ningún otro se tocó.
- **`apps/api` y `plataforma/red`:** no hizo falta tocarlos.
- **Tests vistos en rojo:** los 16 fallaron antes de escribir el código. Después se rompieron 12 reglas, de a una, y las 12 hicieron fallar algún test.
- **Verificación:** lint, límites, trazabilidad y los tipos de `red-ferroviaria`, `api` y `worker`, en verde. Tests de `modulos/red-ferroviaria` (1828), `apps/api` y `apps/worker` (913), en verde. La corrida completa queda para el CI.
- **Revisión:** falta la independiente.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Si una estación se cargó en un km equivocado, el concesionario ya puede corregirlo desde el primer día, con un motivo. Lo equivocado no se borra: queda guardado con el motivo y quién lo corrigió, y ninguna consulta de la red lo muestra. Con el acta de la línea confirmada, o registrada y sin confirmar, el sistema lo rechaza y no cambia nada. Volver a cargar la planilla original no duplica la estación. En un test que ya estaba, `cargaInicial.test.ts`, la lista exacta de rutas tiene ahora una más.
- **Por qué es sensible:** El inventario de la red acompaña el acta (contrato 5.4.2) y es la defensa del concesionario en los dos primeros años (9.6.7). Esta corrección cambia dónde estuvo una estación, también en fechas pasadas, justo antes de esa firma.
- **Qué mirar:** La hace una sola persona, sin que otra la apruebe. Quien confirma el acta no ve estas correcciones en el listado de lo que se sacó y se corrigió: solo quedan en la auditoría. ¿Alcanza con eso, o tienen que estar en ese listado? Además, el acta todavía no congela las estaciones: lo suma la tarea T1-611, que tiene que estar antes de la primera toma de posesión.
- **Si está mal:** Si el control del acta fallara, el km de una estación podría cambiar después de la firma y hoy no saltaría al comparar la red con el inventario congelado: solo quedaría en la auditoría. Si alguien corrige con un km equivocado antes del acta, se corrige otra vez; después del acta, solo desde un día posterior.
