---
id: T1-476
titulo: Bienes: prioridad alta: otra persona confirma el congelamiento del inventario inicial
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-432]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

`congelarInventarioInicial` (`src/aplicacion/inventarioInicial.ts`) lo hace una sola persona, sin confirmación, y no tiene vuelta atrás. Con la fecha o la referencia del acta mal escritas, la red solo podría confirmar la suya repitiendo el error, y la fecha corre la línea de base de 2 años. En la red ya se decidió que no alcanza una sola persona. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Una persona del concesionario con alcance sobre la línea entera pide congelar, con la fecha y la referencia del acta. Otra, con el mismo alcance, lo confirma o lo rechaza con motivo. Quien pidió puede retirarlo. Sin confirmar no congela nada.
- Antes de confirmar se ve qué se va a congelar, con su huella. Si el contenido cambió desde el pedido, responde 409 y hay que pedirlo de nuevo.
- Si la red tiene confirmada otra acta, responde 409 al pedir y al confirmar, con la regla y el orden de candados de [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md).
- La base también impide que confirme quien pidió. Las dos personas quedan en la auditoría y en el inventario congelado. Con dos confirmaciones a la vez se congela una sola vez.
- La ruta de un solo paso sigue abierta y anda igual hasta [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md), para no romper la carga de datos de prueba. La nota de la PR lo dice.
- Tests vistos en rojo por cada regla. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.2 y 9.6.7; ADR 0017; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** el congelado no tiene vuelta atrás.
- Pedida por la sesión de revisión en la PR #482, 2026-12-25.

### Plan (2026-12-25)

- Imitar el acta de la red (`modulos/red-ferroviaria`, `0020-actas-de-tdp.sql`) y las rutas del cierre de fotos del módulo. Tabla `pedidos_de_congelamiento`, migración 0019, seis rutas nuevas con el permiso `bienes.inventario-inicial`.
- Partir `congelarInventarioInicial` en dos piezas, qué se congela y guardarlo, que usan la ruta de un paso y la confirmación.
- Sin ADR: es el patrón de dos personas que ya existe y la decisión del 2026-12-25 en `plan/decisiones.md`.

### Resultado

- **Hecho:** pedir, mirar, listar, confirmar, rechazar y retirar, con sus reglas en el dominio y también en la base (`SPEC.md`, «Lo pide una persona y lo confirma otra»). El motivo está marcado como reservado: no va en los eventos y en la auditoría figura `[reservado]`.
- **La ruta de un solo paso sigue abierta hasta T1-478:** hasta entonces una sola persona todavía puede congelar. Lo nuevo en esa ruta es que deja `sin_efecto` el pedido abierto de la línea, y que la respuesta suma `pedidoId` y `pedidoPor`, nulos.
- **Contenido cambiado:** el informe cerrado no cambia. La huella puede cambiar si el maestro de un bien suma una versión que rige desde el instante del cierre, que es lo que hace el test por la API, o desde antes: una edición que estaba en curso al cerrar. Este segundo caso se vio leyendo el código y no tiene test.
- **Límites:** mirar el pedido no compara con el acta de la red, porque ese puerto toma un candado; se compara al pedir y al confirmar. La API ya conecta ese control (T1-454); la carga de datos de prueba, todavía no (T1-457).
- **Dos transacciones a la vez, solo por SQL:** la base sola puede dejar un pedido abierto en una línea congelada. En la aplicación lo evita el candado. Ese pedido no congela nada y se puede terminar: pasa a `sin_efecto` si se congeló en un solo paso; si se congeló con otro pedido, se rechaza o se retira.
- **Carácter nulo en la referencia del acta:** responde 422 `acta-invalida` al pedir (antes, 500) y también en la ruta de un solo paso, donde antes el 422 venía de la auditoría con otro código (`auditoria-fuera-de-limite`).
- **La misma persona:** la base y el dominio comparan igual, con los mismos espacios, y las mayúsculas acentuadas no dependen de la configuración regional de la base (`pg_c_utf8`, de PostgreSQL 17). Queda una diferencia que no se puede igualar: letras que Unicode sumó después de la versión 15.1, la de PostgreSQL 17, que Node ya conoce (110 de 3068 pares de mayúscula y minúscula, de alfabetos poco usados). Ahí el dominio, que controla primero, es el más estricto.
- **`sin_efecto`:** la sesión de revisión confirmó la regla; queda como está.
- **Sin pantalla:** el módulo no tenía una para congelar, y esta tarea no la pide.

### Verificación

- Los tests nuevos se escribieron después del código, no antes. Se sacaron reglas del código o de la migración, 36 mutaciones, y las 36 dieron rojo, pero no cubrían todas las condiciones de la base: la revisión encontró varias sin un test que las sostuviera. De esas 36, cuatro pasaron en verde la primera vez, y se reforzaron los tests nuevos: la empresa del pedido, y en la base la huella, la fecha y quién pidió.
- **Después de la revisión**, otras 32 mutaciones en los triggers de la 0019 y en `es_la_misma_persona`, 30 en rojo:
  - la comparación de lo pedido, entera y cada uno de sus nueve datos por separado (10), y que el pedido termina una sola vez (1);
  - confirmar: el inventario es ese, es de ese pedido y lo congeló quien confirma (3);
  - `sin_efecto`: el inventario es ese, de la empresa, de la línea y sin pedido (4);
  - congelar con un pedido: abierto y con cada uno de sus siete datos (8); y que un pedido nace abierto (1);
  - el inventario nombra un pedido confirmado con él: la regla entera (1); los espacios y las mayúsculas de los ids (2).
  - Las dos que quedan en verde son las mitades de esa última regla, `confirmado` e `inventario_id`: con lo que ya exigen las otras, cada una implica a la otra.
  - Que el inventario sea ese (al confirmar y en `sin_efecto`) dio verde la primera vez y se le sumó su caso. Estos tests miran también el mensaje, porque varias reglas dan el mismo código.
- Los tests del inventario con un pedido rechazado o retirado, del carácter nulo y de la comparación de ids se vieron en rojo antes de corregir.
- Revisión hecha por el mismo agente con los criterios de `revisor-codigo` y `revisor-seguridad`, porque no tenía cómo lanzar subagentes. **No es una revisión en contexto limpio.** Sin problemas pendientes.
- Se corrieron `modulos/bienes` y los tests de `apps/api`, `apps/worker` y `apps/datos-de-prueba` que usan el inventario inicial. La corrida completa queda para el CI.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** congelar el inventario inicial de una línea se puede hacer entre dos personas del concesionario. Una lo pide con la fecha y la referencia del acta, y otra lo confirma o lo rechaza. La primera lo puede retirar. Antes de confirmar se ve lo que se va a congelar, y si cambió desde el pedido no se congela. El camino de una sola persona sigue abierto hasta T1-478.
  Asserts cambiados: en `modulos/bienes/src/http/plugin.test.ts` la lista exacta de rutas suma las seis nuevas, y en `modulos/bienes/src/db/migraciones.test.ts` la lista exacta de columnas de empresa y línea suma las dos de la tabla nueva. Los dos exigían la lista sin ellas y exigen todo lo de antes. En `modulos/bienes/src/http/credencialDeLaAplicacion.test.ts` solo hay tests nuevos.
- **Por qué es sensible:** lo congelado no tiene vuelta atrás, y con la fecha del acta empiezan los dos años de la línea de base (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** si alguien congela por el camino de una sola persona cuando hay un pedido esperando, ¿está bien que valga ese congelamiento y el pedido quede sin efecto, o hasta T1-478 debería frenarse? Por ese camino también puede congelar un operador o un subcontratista de la concesionaria con alcance sobre la línea entera, como antes; los pedidos, en cambio, son solo del concesionario.
- **Si está mal:** una línea podría quedar congelada con una fecha que nadie más miró, y eso no se puede deshacer desde la aplicación. Hoy eso ya es posible por el camino de una sola persona.
