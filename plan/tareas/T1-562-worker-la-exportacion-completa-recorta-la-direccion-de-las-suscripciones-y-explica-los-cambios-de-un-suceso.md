---
id: T1-562
titulo: Worker: la exportación recorta las direcciones y explica los cambios de un suceso
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-547, T1-496]
requisitos: [REQ-PLA-011, REQ-PLA-004]
requiere_humano: true
---

## Objetivo

La exportación completa lleva entera la dirección de cada sistema suscripto (`eventos.suscripciones.url`), que puede tener una clave en el camino o en la consulta: [T1-547](T1-547-eventos-una-suscripcion-no-admite-usuario-ni-clave-en-la-direccion.md) rechaza solo el usuario y la clave. Además su manifiesto no aclara cómo se lee la lista de cambios de un suceso, y el del expediente sí ([T1-496](T1-496-sucesos-prioridad-alta-el-expediente-dice-que-cambio-desde-que-se-informo-el-suceso.md)). **Lo primero tiene que estar antes de dar de alta la primera suscripción externa.**

## Criterio de aceptación

- De la dirección salen solo el protocolo, el servidor y el puerto. El camino tampoco: muchos receptores ponen ahí la clave.
- Vale en las dos exportaciones, con y sin los datos reservados: es una credencial, como `suscripciones.secreto`.
- Una dirección guardada que no se puede leer sale como «[no se puede leer]», nunca entera, y no corta la exportación.
- El manifiesto o la documentación de la exportación dice que la dirección sale recortada.
- La nota dice si otra tabla de `eventos` o la auditoría guarda la dirección, y qué se hizo.
- Tests con la clave en el usuario, el camino, la consulta y el fragmento, buscando en todo el archivo exportado.
- El manifiesto lleva la nota sobre los cambios de un suceso: el texto se toma de `@crm/sucesos/contratos`, no se escribe de nuevo.
- El test que exige `CREDENCIALES_POR_ESQUEMA.eventos` igual a `["suscripciones.secreto"]` no se afloja: si cambia, es para sumar. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; contrato 7.6.4.2; técnico 9.2.6; REQ-PLA-004 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- Decidida por la sesión de revisión en las PR #572 y #573, 2026-12-28, por delegación.

### Qué se hizo (2026-12-28)

- **De cada dirección salen el protocolo, el servidor y el puerto,** con y sin los datos reservados (`apps/worker/src/exportacion/direccionesDeSuscripciones.ts`). El puerto del protocolo no se escribe (`https://a:443/x` sale `https://a`) y un servidor con acentos sale en punycode, que es como se lo busca en la red.
- **Por qué no es una regla de la exportación.** `exportarEsquemaCompleto` no aplica `reglas` con `incluirReservados`, y ponerla en `credenciales` dejaría la columna afuera entera. Se recorta la fila que devuelve la base, antes de que la exportación la escriba: es el mismo camino en los dos modos, la dirección entera no llega al disco, y las filas y las huellas son las del archivo recortado.
- **Si el recorte dejara de aplicarse, la exportación falla.** Se compara cuántas direcciones se recortaron con las filas que dice el manifiesto.
- **«[no se puede leer]»** sale si la dirección no se puede leer, si no tiene servidor (`mailto:…`) o si queda una `@` sin codificar después del servidor. Ninguna corta la exportación.
- **El manifiesto del paquete suma `notas`,** como el de la exportación de sucesos: una dice que la dirección sale recortada; la otra es `NOTA_DE_LOS_CAMBIOS_DEL_SUCESO`, importada de `@crm/sucesos/contratos`. Si ese texto cambia, cambia solo.
- `CREDENCIALES_POR_ESQUEMA.eventos` sigue igual a `["suscripciones.secreto"]`, y su test también.

### Dónde más podría estar la dirección

- **`eventos.entregas`:** no la guarda. `ultimo_error` lleva un texto fijo o el código del error (`motivoDeFalla`, `plataforma/eventos/src/despachador.ts`).
- **`eventos.outbox` y `eventos.recepciones`:** no. Dar de alta o pausar una suscripción no publica ningún evento.
- **Auditoría:** no. `crearSuscripcion` y `cambiarActividad` no auditan. Si una tarea agrega la ruta de alta, no tiene que auditar la dirección entera: la auditoría sale siempre completa.
- **Colas de pg-boss:** el esquema `pgboss` no se exporta, y sus trabajos llevan solo ids.
- No hubo que tocar otro módulo.

### Límites

- **La `@` después del servidor se reserva de más.** `https://usuario:12/ave@servidor` se lee como servidor `usuario` y puerto 12: saldrían el usuario y parte de la clave. No se distingue de una `@` legítima en el camino o la consulta, así que en los dos casos sale «[no se puede leer]». El nombre y el id de la suscripción siguen saliendo.
- Una clave puesta en el nombre del servidor (`https://clave.servidor`) o en el nombre de la suscripción sale: son datos que el criterio deja salir.
- La dirección no figura en `columnasTratadas` del esquema `eventos`: ese campo lo escribe `plataforma/db` solo con sus reglas. Lo dice la nota del manifiesto del paquete.

### Con las PR abiertas

- **PR #579 (T1-563):** no cambia nada. `reglasDeReservadas` tampoco se aplica con los reservados.
- **PR #577 (T1-550):** no cambia nada. `outbox.externo` sale como una columna más.

### Tests y verificación

- `direccionesEnElPaquete.test.ts`: el paquete entero contra PostgreSQL y MinIO, en los dos modos, con un valor único en el usuario, la clave, el camino, la consulta y el fragmento, buscado en todos los archivos tal cual, en hexadecimal y en base64. En rojo antes del código, 6 de 10; los otros 4 son las huellas y el control, que exporta `eventos` sin el recorte y encuentra cada valor.
- `direccionesDeSuscripciones.test.ts`: 25 casos sin base.
- **Cambió un assert existente,** porque la tarea lo pide: en `exportacionCompleta.test.ts`, el test del secreto de una suscripción exigía que `suscripciones.csv` tuviera `https://cnrt.example/webhook`. Ahora exige `https://cnrt.example` sin nada después, y que `/webhook` no esté.
- En verde, con Node 24: lint, límites, trazabilidad, los tipos de `@crm/worker` y Vitest sobre `apps/worker` (29 archivos, 404 tests) y `apps/api` con `herramientas` (30 archivos, 555 tests). `pnpm verificar` entero queda para el CI.
- Las suscripciones de los tests las siembra la dueña de la base: ninguna ruta las da de alta y `crm_app` no escribe en esa tabla.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** en el paquete que se entrega al terminar la concesión, la dirección de cada sistema que recibe avisos sale solo hasta el puerto (`https://servidor:8443`), se pidan o no los datos reservados. El manifiesto lo aclara, y suma cómo se lee la lista de cambios de un suceso. Cambió un assert existente, que exigía la dirección entera.
- **Por qué es sensible:** muchos sistemas ponen una clave en la dirección. Entregada entera, cualquiera con el paquete podría usarla (Ley 25.326, art. 9).
- **Qué mirar:** ¿alcanza con el servidor para quien recibe la concesión? Para seguir mandando avisos va a tener que pedirle la dirección completa a cada sistema, como ya pasa con el secreto. Una dirección con una @ después del servidor sale «[no se puede leer]», porque no se puede saber si lo de antes es una clave.
- **Si está mal:** si falta un dato, la dirección completa sigue en la base y se puede volver a exportar. Si saliera de más, hay que cambiar las claves de los sistemas afectados: un paquete entregado no se recupera. Hoy no hay ninguna suscripción externa dada de alta.
