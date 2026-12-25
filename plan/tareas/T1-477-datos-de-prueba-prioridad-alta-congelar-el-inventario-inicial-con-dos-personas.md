---
id: T1-477
titulo: Datos de prueba: prioridad alta: congelar el inventario inicial con dos personas
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: [T1-457, T1-476]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

La carga congela el inventario inicial de Belgrano con la ruta de un solo paso. [T1-476](T1-476-bienes-prioridad-alta-otra-persona-confirma-el-congelamiento-del-inventario-inicial.md) agrega el pedido y la confirmación. La carga tiene que usarlos antes de que esa ruta se saque.

## Criterio de aceptación

- Un usuario inventado pide congelar y otro, con el mismo alcance, confirma.
- La carga termina igual que hoy, también repetida o cortada entre el pedido y la confirmación, y el inventario de Belgrano queda congelado con su acta.
- Los tests existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-BIE-006.

## Notas

- **Sensible:** va en la cadena de la primera toma de posesión. No toca datos reales.
- Pedida por la sesión de revisión en la PR #482, 2026-12-25.

### Plan y resultado (2026-12-25, corrida autónoma)

- **Plan seguido:** primero los tests, con el cliente falso y con PostgreSQL y S3 reales; después `congelar` en `src/bienes.ts` con el pedido y la confirmación; por último la paginación en `src/contexto.ts` y `src/red.ts`.
- **Dos personas:** pide `concesionario` y confirma `jefe-via-belgrano`. Son usuarios inventados del realm de desarrollo, los dos de la concesionaria, con el rol concesionario y Belgrano entera en su alcance. La carga y sus tests ya no usan la ruta de un solo paso: T1-478 la puede sacar sin tocar este paquete.
- **Corte entre el pedido y la confirmación:** la carga retoma el pedido abierto si lo pidió su usuario con la fecha y la referencia de su acta inventada, y lo confirma el segundo usuario.
- **Pedido de una persona ajena:** no lo confirma ni lo rechaza, no pide otro, no congela, lo avisa y carga lo demás.
- **Decidido en esta tarea, no lo pedía la especificación:**
  - si una persona rechazó o retiró un pedido de Belgrano, la carga no lo vuelve a pedir. Ella nunca rechaza ni retira, así que eso siempre es de una persona;
  - si su pedido quedó abierto y mientras tanto una persona cargó bienes o el acta de la red, no lo confirma, y el aviso dice que hay que rechazarlo o retirarlo.
- **Una base que quedó a medias con la versión anterior** (congelada en un solo paso y sin el acta) se completa igual.
- **Las tres precisiones de la PR #492:**
  - el cargo inventado: la carga no registra ninguna acta en la red, así que ahí no hay nada que reconocer. La que firma con ese cargo es la del inventario inicial, y se aplicó a esa: es suya si la cargó su usuario y las tres partes llevan el cargo inventado;
  - la fecha: el inventario es suyo solo si coinciden la fecha y la referencia del acta. Lo mismo vale para el pedido;
  - la paginación: estaba mal. `listar` pedía las actas de la red con `despuesDe`, que la red ignora: con más de 200 actas de una línea habría leído siempre la primera página, sin terminar. Ahora la red va con `cursor` y los demás módulos con `despuesDe`. Los tramos, que se leían en una sola página de 500, y las importaciones usan el mismo recorrido.

### Asserts y tests existentes que cambiaron

- `src/loDeUnaPersona.test.ts`:
  - «con todo de esta carga, cierra, congela, le pone el acta y lo comunica» y «con un acta de la red descartada, congela igual» exigían un envío a la ruta de un solo paso, el acta y la comunicación. Ahora exigen el pedido, la confirmación, el acta y la comunicación, en ese orden, y que solo la confirmación sea del segundo usuario.
- `src/actaDeLaRed.test.ts`:
  - «con otra fecha u otra referencia…» exigía el 409 al congelar en un paso y 201 con la misma acta. Ahora exige el mismo 409, con el mismo código y detalle y sin rastros, al pedir; con la misma acta, 201 al pedir sin congelar nada, y 200 y un inventario al confirmar;
  - «la carga termina, no cierra el informe…» y «repetir la carga no le sube un acta inventada…» exigían que no hubiera envíos al inventario inicial. Ahora exigen además que no haya pedidos.
  - La preparación registra y descarta un acta antes de la válida, para tener dos que paginar.
- `src/cargarConRed.test.ts`:
  - «no carga ni comunica el acta de un inventario inicial que congeló una persona» lo congelaba en un paso. Ahora son dos casos, con el pedido y la confirmación, donde solo uno de los dos usuarios no es el de la carga. Exige lo mismo que antes, y además que no haya pedidos y que el inventario no cambie;
  - «quien aprueba no es quien registró…» exigía cinco pares; ahora exige esos y el del inventario inicial;
  - «no toca la línea que cargó una persona…» exigía que no hubiera envíos a la red, al informe ni al inventario; ahora tampoco pedidos;
  - «el informe conjunto de Belgrano queda cerrado y el inventario inicial, congelado con su acta» exige además quién pidió, quién confirmó y que no se use la ruta de un solo paso.
- `src/reglas.test-utils.ts`: las reglas de `linea`, `fechaDelActa` y `referenciaDelActa` pasan de `/bienes/inventarios-iniciales` a `/bienes/pedidos-de-congelamiento`, sin cambiar qué exige cada una.

### Verificación

- **En rojo antes del código:** 26 tests, entre ellos la repetición tras el corte entre el pedido y la confirmación, el pedido de una persona ajena, el rechazado y la paginación de la red. La paginación de bienes ya estaba bien: su caso pasó desde el principio.
- **Mutaciones:** se sacó de a una cada condición con que la carga reconoce su pedido, su inventario y su acta: 11, y las 11 dieron rojo.
- **Local:** lint, tipos, límites y trazabilidad de todo el repo, y los tests de `apps/datos-de-prueba` completos (888), en verde. La corrida completa del repo queda para el CI.
- **Revisión:** la primera la hizo la misma sesión. Después la miraron revisores en contexto limpio, sin hallazgos.
- **Sin cumplir o sin probar:**
  - si una persona usa los mismos dos usuarios de la carga y copia la fecha y la referencia del acta inventada, la carga no la distingue y sigue ese inventario como propio;
  - si alguien responde o cambia algo justo entre que la carga mira y confirma, casi siempre la ruta contesta un error, la carga se corta y al repetirla termina. Hay dos casos en que congela igual: si en ese intervalo una persona registra el acta de la red y queda pendiente, el inventario se congela con el acta inventada y la de esa persona ya no se puede confirmar; y si alguien carga o cambia un bien después del cierre del informe, se congela lo del informe cerrado. Es solo una base de pruebas, y ya pasaba con un solo paso. No tiene test (corregido por la sesión de revisión, PR #501).
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** la carga de datos de prueba ya no congela el inventario inicial de Belgrano con una sola persona: un usuario inventado lo pide y otro lo confirma. Si se corta entre los dos pasos, al repetirla confirma el pedido que ella misma dejó. Si el pedido lo hizo, lo rechazó o lo retiró una persona, la carga no lo toca, no congela, lo avisa y sigue. Para dar por suyo un inventario mira quién lo pidió, quién lo confirmó, la fecha y la referencia del acta; para dar por suya el acta firmada mira también el cargo inventado. Los listados de la red ahora se leen enteros.
  Asserts cambiados: en `src/loDeUnaPersona.test.ts` dos tests exigían el envío a la ruta de un solo paso y ahora exigen el pedido y la confirmación de otro usuario. En `src/actaDeLaRed.test.ts` el rechazo por un acta distinta a la de la red se exigía al congelar en un paso y ahora se exige al pedir, y congelar se exige al confirmar; otros dos exigen además que no haya pedidos. En `src/cargarConRed.test.ts` cuatro tests exigen lo de antes con el pedido incluido, y uno de ellos pasó a ser dos casos. En `src/reglas.test-utils.ts` tres reglas pasaron a la ruta nueva. Las Notas los nombran uno por uno.
- **Por qué es sensible:** va en la cadena de la primera toma de posesión: T1-478 saca la ruta de un solo paso y necesita que la carga no la use. No toca datos reales: la carga solo admite una base sin migrar o una marcada como de pruebas.
- **Qué mirar:** si en una base de pruebas una persona rechazó el pedido de la carga, al repetirla no lo vuelve a pedir y el inventario inicial de Belgrano queda sin congelar, con un aviso. ¿Está bien que lo siga esa persona, o conviene que la carga lo pida de nuevo?
- **Si está mal:** la base de pruebas queda sin el inventario inicial de Belgrano, y se puede pedir y confirmar a mano por la aplicación, o queda congelado con el acta inventada, que no se deshace: hay que empezar con una base nueva. En los dos casos, la aplicación no cambia.
