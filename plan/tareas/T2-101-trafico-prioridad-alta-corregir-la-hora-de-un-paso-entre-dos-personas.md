---
id: T2-101
titulo: Tráfico: prioridad alta: corregir la hora de un paso ya informado, entre dos personas
etapa: 2
modulo: modulos/trafico
estado: hecha
depende: [T2-05, T2-88, T2-102]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

De la hora del primer paso de un tren depende si responde BCyL o el concesionario (contrato 5.5.2). Los pasos no se editan ni se borran, así que hoy una hora mal informada deja al tren del lado equivocado para siempre. **Va antes de la primera toma de posesión real.**

## Criterio de aceptación

- Una persona del concesionario pide la corrección, con la hora corregida, el motivo y el respaldo, y la confirma otra. Quien la pidió no la confirma (409 o 403, el que use el módulo). El operador que informó el paso no puede pedirla ni confirmarla (403) (tests por ruta).
- No se edita ni se borra nada: es un registro nuevo que apunta al paso. Quedan a la vista la hora original, la corregida, quién la pidió, quién la confirmó y por qué (test). La base rechaza cambiar o borrar el registro (test).
- Vale para la hora de cualquier paso, no solo del primero. Una hora posterior al reloj da 422 (tests).
- Con la corrección confirmada, de quién es el tren se vuelve a calcular con la hora corregida y se publica un evento. Mientras está pedida no cambia nada (tests).
- El 409 al cambiar la hora de la toma de posesión mira la hora corregida (test).
- Usa el mismo candado por línea que las transiciones, con la carrera probada entre confirmar una corrección, informar un paso y cambiar la hora de la toma.
- La confirmación dice si el tren cambia de lado, y de cuál a cuál (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita y publica su evento en el outbox; el evento queda en `SPEC.md`. La tabla nueva lleva `empresa_id` y `linea`, con índice. Migración nueva: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Un usuario de otra empresa no ve nada ajeno y recibe 404. Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1 y 5.5.2; técnico 9.2
- [plan/requisitos/TRA.md](../requisitos/TRA.md)

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Decidida por la sesión de revisión, 2026-12-30, por delegación, en la revisión de la PR #633.
- Ajustada el 2026-12-30 por [T2-103](T2-103-plan-seguimientos-de-las-pr-631-y-633.md): va después de [T2-102](T2-102-trafico-prioridad-alta-la-hora-de-la-toma-dice-que-trenes-cambian-de-lado.md).
- Si la colección es nueva, la suma a la lista que declara el módulo para [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md).
- **Hecha (2026-12-30, corrida autónoma).** Migración `0008-correccion-de-la-hora-de-un-paso.sql`, reglas en `src/dominio/correcciones.ts`, casos de uso en `src/aplicacion/correcciones.ts`, rutas en `src/http/correcciones.ts` y tests en `src/http/correcciones.test.ts` y `src/db/correcciones.test.ts`.
  - La corrección es un registro aparte que apunta al paso. El paso, su auditoría y su marca de desfase no se tocan (test). La vista `trafico.pasos_de_circulacion` da la hora que vale, y la lee todo lo que decide de quién es un hecho.
  - El pedido y la confirmación traen `cambioDeLado`: `de`, `a`, `cambiaElHecho` y `cambiaElTren`.
  - Con una corrección confirmada usan la hora corregida la cuenta de T2-102, el 409 al cambiar la hora de la toma y de quién es cada tren, con un test de cada uno.
- **Con una hora de la toma pendiente:** si se confirma una corrección que cambia lo que contaba, confirmar esa hora da 409 (tests en la primera carga, en un cambio más temprano y en uno más tarde). Dos correcciones que se compensan dejan los mismos números con otros trenes, como avisaba la nota de T2-102: el pedido guarda ahora la huella de cuáles cambian, y también da 409 (test). Al revés, si la hora de la toma cambia con una corrección pendiente y el hecho ya no pasa de lado como decía, confirmar la corrección da 409 `cambio-de-lado-distinto` (test).
- **Para [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md): hay una colección nueva.** `/trafico/pedidos-de-correccion-de-hora`, con el recurso `trafico.pedido-de-correccion-de-hora` en sus cinco rutas (listado, alta, detalle, `/:id/confirmacion` y `/:id/descarte`). Se monta con el puerto `tomaDePosesion`, como las otras tres. El alta lleva la `linea` en el cuerpo y el detalle la responde, así el modo degradado sabe de qué línea es; una `linea` que no es la del tren da 422. `apps/api` no se tocó, y el módulo todavía no declara la lista de colecciones: es de T2-89.
- **Decisiones tomadas, por lo conservador** («Interpretación: validar con el asesor» en la primera):
  - Pasar un tren propio a BCyL con una corrección no pide una aceptación aparte, como sí al cambiar la hora de la toma. El motivo y el respaldo son siempre obligatorios y quien confirma ve el cambio de lado.
  - La programación no se corrige (422): no es un hecho de la operación, y su hora la puso el sistema.
  - La hora corregida va al segundo, como se muestra, y no puede ser la que ya vale. No se compara con las de los otros pasos, como tampoco la que se informa.
  - Un paso se puede corregir más de una vez: vale la última confirmada y todas quedan a la vista.
  - Un operador tampoco lee el `respaldo`, que es texto libre: el pedido nombraba el motivo y todo lo que hable de trenes ajenos. En la hora de la toma sí lo lee, por la revisión de T2-102.
  - «La base rechaza cambiar el registro»: lo pedido no cambia nunca. El único `UPDATE` que admite es responderlo, una vez, como los pedidos de la toma de posesión.
- **Los eventos** (`trafico.correccion-de-hora-pedida`, `-confirmada` y `-descartada`) hablan de un solo tren y no llevan textos ni personas: `SPEC.md` dice que pueden llegarle al operador que lo corre, y a ningún otro. Hoy no están declarados externos (test).
- **Asserts existentes que cambiaron,** los tres solo por lo que se agrega:
  - `src/http/circulaciones.test.ts`, el del paso informado con la hora corrida: `primerHecho` exigía cinco campos exactos; ahora exige los mismos y `horaCorregida: null`.
  - `src/http/circulaciones.test.ts`, el de la auditoría de cada paso: exigía que lo auditado fuera el paso de la respuesta sin `pertenencia`; ahora, sin `pertenencia` ni `horaCorregida`, y exige además que esa hora venga en `null`. Lo que se audita no cambió.
  - `src/http/plugin.test.ts`: exigía 19 rutas; ahora 24, y las cinco nuevas con su permiso exacto.
- **Verificación, con Node 24:** lint, límites, trazabilidad y tipos (tráfico, API, worker y datos de prueba) en verde; `modulos/trafico` entero (291 tests) y `apps/api` con `apps/worker` (913 tests) en verde.
  - **Los tests de esta tarea se escribieron después del código, no antes.** Para verlos en rojo se rompió el código de a una cosa: sin las rutas fallan los 27 de `src/http/correcciones.test.ts`. Usar la hora original en la cuenta, en su rango, en el 409, en los pasos previos o en de quién es el tren, sacar la huella, cualquiera de los dos candados o la comparación de los lados, y mostrarle los textos al operador hicieron fallar, cada una, al menos un test.
  - La corrida completa queda para el CI. `/delta4c-dev:revision` no se pudo correr: no está disponible en esta sesión.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** La hora mal informada de un paso de un tren ahora se puede corregir. Una persona de la concesionaria lo pide, con la hora buena, el motivo y el documento que la respalda, y otra lo confirma. El informe original no se toca: quedan a la vista las dos horas, quién la pidió, quién la confirmó y por qué. Al pedir y al confirmar, el sistema dice si el tren pasa de BCyL al concesionario o al revés. Desde la confirmación, todo lo que decide de quién es un tren usa la hora corregida. Si había un cambio de la hora de la toma de posesión sin confirmar y la corrección altera lo que contaba, hay que pedirlo de nuevo. Un operador no puede corregir. De sus propios trenes ve las dos horas, pero no los textos escritos. Todo queda en la auditoría. Todavía no se usa: las rutas se conectan en otra tarea. Cambiaron tres controles en tests existentes, solo por los campos y las rutas nuevas.
- **Por qué es sensible:** De la hora del primer paso depende si responde BCyL o el concesionario (contrato 5.5.2). Dos personas de la concesionaria pueden pasar un tren de un lado al otro.
- **Qué mirar:** ¿Alcanza con dos personas de la concesionaria, el motivo y el respaldo, o hace falta avisarle a BCyL, a la autoridad o al operador que informó la hora? Pasar un tren propio a BCyL no pide una aceptación aparte, como sí al cambiar la hora de la toma: ¿corresponde? El sistema acepta una hora corregida que no guarda el orden con los otros pasos del tren, igual que cuando se informa. El motivo y el respaldo los leen todos los que ven el tren, también el subcontratista y la CNRT. La pantalla tiene que mostrar el cambio de lado antes de confirmar. Interpretación: validar con el asesor.
- **Si está mal:** Nada se borra ni se reescribe: se pide otra corrección por el mismo camino, también para volver a la hora original, y todo se vuelve a calcular. Quedan a la vista todas. Los avisos ya publicados a otros módulos no se retiran: hay que volver a calcular con la hora nueva.
