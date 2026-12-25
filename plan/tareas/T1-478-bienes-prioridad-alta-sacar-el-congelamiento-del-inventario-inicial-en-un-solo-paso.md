---
id: T1-478
titulo: Bienes: prioridad alta: sacar el congelamiento del inventario inicial en un solo paso
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-476, T1-477, T1-481, T1-490]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-476](T1-476-bienes-prioridad-alta-otra-persona-confirma-el-congelamiento-del-inventario-inicial.md) deja la ruta de un solo paso para no romper la carga de datos de prueba. Una vez que [T1-477](T1-477-datos-de-prueba-prioridad-alta-congelar-el-inventario-inicial-con-dos-personas.md) y los tests de la API ([T1-481](T1-481-api-prioridad-alta-los-tests-del-acta-congelan-bienes-con-dos-personas.md)) usan las dos personas, hay que sacarla: mientras esté, una sola persona puede congelar. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- No queda ninguna ruta ni función exportada que congele sin la confirmación de otra persona. La base tampoco lo permite.
- Los asserts que hoy congelan en un paso pasan a hacerlo con el pedido y la confirmación, sin ser más débiles, y la PR los lista uno por uno. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** el congelado no tiene vuelta atrás.
- Pedida por la sesión de revisión en la PR #482, 2026-12-25.
- El primer intento se frenó, sin PR: el test del worker que siembra un inventario sin pedido dejaría de andar. Lo resuelve antes [T1-490](T1-490-worker-prioridad-alta-el-test-de-los-pdf-del-acta-siembra-un-inventario-confirmado-por-dos-personas.md). Con un cambio temporal, `apps/api` y `apps/datos-de-prueba` dieron verde, y nadie más usa la ruta para congelar.
- Para retomarla, visto en el código: la 0019 ya exige que el inventario coincida con el pedido que nombra y que lo congele otra persona; falta que el pedido sea obligatorio, por ejemplo con un `check` `not valid`, como en la migración 0003 de `modulos/acceso`. `guardarInventarioInicial` también se exporta y acepta un pedido nulo. El estado `sin_efecto` y su evento ya no se producirían, pero se tienen que seguir leyendo. `docs/arquitectura.md`, línea 530, queda vieja: se suma una línea que lo aclara.

### Plan y resultado (2026-12-25)

- **Plan:** primero los tests, vistos en rojo; después sacar la ruta y la función, y exigir el pedido en la base con la migración 0020. Entra en una sola PR: el código que cambia es poco y casi todo lo demás son tests.
- **Se sacaron** `POST /bienes/inventarios-iniciales` (ahora 404) y `congelarInventarioInicial`. Se buscó en todo el repo: fuera del módulo nadie las usaba. `guardarInventarioInicial` sigue exportada dentro del módulo, pero exige el pedido, y la base rechaza la transacción si no termina confirmado por otra persona.
- **La base:** `congela_con_pedido`, un `check` `not valid` en `bienes.inventarios_iniciales`. Rige también para la dueña de la base, no solo para `crm_app`.
- **UPDATE de una fila vieja:** el `check` también se le aplicaría. Se buscó: ningún camino actualiza `bienes.inventarios_iniciales`. El trigger de la 0006 rechaza todo `UPDATE` y `crm_app` no tiene el permiso. El acta y las comunicaciones van en sus propias tablas. Si algún día una migración tiene que cambiar esas filas, va a tener que contar con este `check`.
- **Lo viejo:** `src/http/inventarioSinPedido.test.ts` migra hasta la 0019, congela dos líneas sin pedido (una con un pedido abierto, que queda `sin_efecto`), aplica la 0020 y controla que se lean por las rutas, la línea de base, la consulta que usa la red y la exportación completa, que se verifiquen y que se les cargue el acta y las comunicaciones. Las filas viejas las escribe el test con SQL, imitando lo que guardaba la ruta, porque la función ya no existe.
- **`sin_efecto` y su evento:** ya no los produce la aplicación. Siguen en el contrato, el esquema y los filtros para leer los guardados. Por SQL, y solo en una línea congelada antes sin pedido, la base todavía deja terminar así un pedido que hubiera quedado abierto; desde la aplicación se rechaza o se retira.
- **Cambia quién puede:** por la ruta que se sacó también podía congelar un operador o un subcontratista de la concesionaria con la línea entera. Ahora solo el concesionario, como ya pedía T1-476.
- **Límite:** «otra persona» es otro usuario. Si alguien tiene dos usuarios, el sistema no lo sabe.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

### Asserts y tests existentes que cambiaron

Todos en `modulos/bienes/src`. Dos ayudantes nuevos en `entorno.test-utils.ts`: `congelarPorHttp` exige 201 al pedir, con el pedido abierto y sin inventario, 200 al confirmar otra persona, y que el inventario diga quién pidió, quién confirmó y la huella del pedido; `congelarEntreDos` hace lo mismo con los casos de uso, que fallan si algo no se puede.

**Tests que existían solo por la ruta que se sacó (se convirtieron, ninguno se borró):**

1. `http/pedidosDeCongelamiento.test.ts`, «congela como siempre y, si había un pedido abierto, lo deja sin efecto…» → «la ruta no existe y no congela, con o sin un pedido abierto, que sigue abierto hasta que lo confirma otra persona». Antes: 201 con una sola persona y el pedido `sin_efecto` en la misma transacción, que ya no se respondía. Ahora: 404 sin congelar nada, el pedido sigue abierto, quien pidió no lo confirma (403), otra persona sí, en la misma transacción que el inventario, y después no se responde. Que el `sin_efecto` guardado no se responda lo cuida `inventarioSinPedido.test.ts`.
2. El mismo archivo, «si se congela en un paso mientras se confirma el pedido, queda una sola vez, en los dos órdenes» → «si se vuelve a pedir mientras se confirma, queda congelado una sola vez, en los dos órdenes…». Antes competían la ruta y la confirmación; ahora, un pedido nuevo y la confirmación, y la ruta da 404.
3. `http/sinElActaDeLaRed.test.ts`, «congelar en un paso responde 503 o 500 y no guarda nada, tampoco si había un pedido abierto» → «la ruta de un solo paso no existe; con dos personas, pedir y confirmar responden…». Antes: ese error en la ruta, con y sin pedido abierto. Ahora: 404 en la ruta y ese mismo error, entero, al pedir y al confirmar, con y sin pedido abierto, sin guardar nada.
4. `http/credencialDeLaAplicacion.test.ts`, «POST /bienes/inventarios-iniciales escribe el inventario congelado, lo audita y publica en una sola transacción» → «POST /bienes/pedidos-de-congelamiento/:id/confirmacion escribe el inventario congelado…; en un solo paso no hay ruta». Exige lo mismo (la fila, la auditoría y el evento en una transacción, como `crm_app`), con 200 en vez de 201, y 404 en la ruta.
5. `db/migraciones.test.ts`, «congelar sin pedido sigue valiendo; con uno abierto queda sin efecto, y solo entonces» → dos tests. «hasta la 0019 se congelaba sin pedido…» exige lo mismo que antes, sobre una base en la 0019, y además que la 0020 no lo cambie. «congelar sin pedido no vale…» exige que la base de hoy lo rechace, como `crm_app` y como la dueña.

**Asserts que pasaron al pedido y la confirmación:**

6. `http/pedidosDeCongelamiento.test.ts`, «no se pide sin el acta…»: antes, la referencia con el carácter nulo daba 422 `acta-invalida` en las dos rutas. Ahora, al pedir, con cada una de las dos personas, y además sin que quede ningún pedido.
7. `http/inventarioInicial.test.ts`:
   - sin el informe cerrado y sin la fecha o la referencia: antes 422 al congelar y ningún inventario; ahora el mismo 422 y las mismas faltas al pedir, y ni inventario ni pedido;
   - quien ve un solo ramal: antes el subcontratista del C-3 recibía 404. Ahora un concesionario de ese ramal recibe 404, y el subcontratista, 403, porque los pedidos son del concesionario. Otra empresa sigue en 422;
   - el congelamiento: antes 201, con `location` al inventario y `congeladoPor` de quien lo hacía. Ahora 201 al pedir, con `location` al pedido y sin inventario, y 200 al confirmar; el inventario dice las dos personas y la huella es la del pedido. «Sin firmas» se exige en las tres respuestas, antes en una. Los asserts del contenido, el evento y la auditoría no cambiaron;
   - otro congelamiento: antes 409 a una persona; ahora 409 `conflicto` a las dos, sin que quede un pedido.
8. `http/actaDeLaRed.test.ts`: con otra acta que la de la red, antes 409 al congelar; ahora el mismo 409 al pedir y, por separado, al confirmar un pedido hecho antes. Sin poder leer la red, antes 500 al congelar; ahora al pedir y al confirmar. Las dos a la vez: antes competía el congelamiento y daba 201; ahora la confirmación, que da 200. Los rastros cuentan también el pedido confirmado.
9. `http/sinElActaDeLaRed.test.ts`: quien solo ve otra línea, antes 404 en la ruta y al pedir; ahora al pedir y al confirmar. El OpenAPI, antes el 503 en tres rutas; ahora en las dos que quedan, y la otra no figura.
10. `http/plugin.test.ts`: la lista exacta de rutas pierde `POST /bienes/inventarios-iniciales`.
11. `db/migraciones.test.ts`:
    - «un inventario inicial por empresa y línea…»: antes el inventario se insertaba sin pedido, y se exigía el código 23514 sin el registro completo y 23505 para el segundo de la línea. Ahora se inserta con su pedido confirmado. El primero exige además que sea `registro_del_congelamiento_completo`. El segundo no llega a pedirse (23514), y con los triggers apagados exige el mismo 23505, con el nombre de la restricción;
    - «se congela exactamente lo pedido…»: congelar sin nombrar el pedido abierto, antes fallaba al terminar la transacción; ahora, al insertar, por `congela_con_pedido`.

**Solo cambió la preparación, sin cambiar asserts** (antes un 201 de la ruta, ahora los de `congelarPorHttp` o `congelarEntreDos`): `consultas.test.ts`, `credencialDelWorker.test.ts`, `aplicacion/conciliacionDePdfsDelActa.test.ts`, y en `http/`, `actaDelInventario`, `constatacionDelReclamo`, `historialDeLosPdfDelActa`, `reclamos` y `verificacionDelInventario`. `http/inventarioDelInformeCerrado` exigía ahí mismo el 201 de la ruta; ahora exige que el inventario nombre a quien lo pidió y a la otra persona que lo congeló.

### Verificación

- **En rojo antes del código:** 15 tests, y el archivo nuevo entero, que no llegaba a armarse sin la 0020.
- **En verde:** lint, tipos, límites y trazabilidad de todo el repo; `modulos/bienes` completo (58 archivos, 695 tests); y 15 archivos de `apps/api`, `apps/worker` y `apps/datos-de-prueba` que congelan un inventario o miran las rutas (609 tests). No se corrió la suite completa ni la cobertura: quedan para CI.
- **Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre el commit a48c35d, sin hallazgos.
- **Al restaurar un respaldo:** uno de solo datos, sobre un esquema ya migrado, rechaza los inventarios viejos que no tienen pedido, y `validate constraint` falla con ellos. Un `pg_dump` completo no tiene ese problema. No se probó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** ya no se puede congelar el inventario inicial de una línea con una sola persona. Una del concesionario lo pide y otra lo confirma; no hay otra ruta, y la base rechaza un inventario nuevo sin ese pedido. Lo congelado antes en un solo paso se sigue leyendo, verificando y exportando, y se le puede cargar el acta y las comunicaciones.
  Asserts cambiados, todos en `modulos/bienes/src`: en `http/pedidosDeCongelamiento.test.ts`, `http/sinElActaDeLaRed.test.ts`, `http/credencialDeLaAplicacion.test.ts` y `db/migraciones.test.ts`, cinco tests exigían que la ruta de un solo paso o congelar sin pedido anduviera, o que diera su error; ahora exigen que no exista o que la base lo rechace, y lo que cuidaban lo exigen con dos personas.
  En `http/inventarioInicial.test.ts` y `http/actaDeLaRed.test.ts` congelar daba 201, o su error, en un paso; ahora se exige 201 al pedir y 200 al confirmar otra persona, y los errores al pedir o en los dos pasos. En `http/plugin.test.ts` la lista de rutas pierde esa. Las Notas los nombran uno por uno.
- **Por qué es sensible:** lo congelado no tiene vuelta atrás, y con la fecha del acta empiezan los dos años de la línea de base (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** el día de la toma de posesión, ¿va a haber por lo menos dos personas con usuario de concesionario y con la línea entera a su cargo? Con una sola no se puede congelar, y no hay un camino de emergencia. Tampoco pueden hacerlo un operador ni un subcontratista, que antes sí podían.
- **Si está mal:** si falta la segunda persona, el pedido queda abierto y la línea sin congelar, sin perder nada, hasta que haya otro usuario que lo confirme. Si la base rechazara por error un pedido bien hecho, no se guarda nada de esa confirmación y se arregla con otra migración. Lo que no se deshace es que dos personas confirmen una fecha equivocada: el sistema no lo puede saber, salvo que la red ya haya confirmado otra acta.
