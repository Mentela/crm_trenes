---
id: T1-564
titulo: Bienes: prioridad alta: la huella del inventario inicial no deja probar nombres
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-536, T1-557]
requisitos: [REQ-BIE-005, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

La huella del inventario inicial sale en el acta, en la auditoría, en el evento y en el pedido. Con ella y con los datos que no son reservados se puede rearmar el contenido y probar nombres de personas hasta acertar, aunque el contenido salga tapado. **Tiene que estar antes de la primera toma de posesión:** después la huella ya está impresa en el acta y no se puede cambiar.

## Criterio de aceptación

- Al pedir el congelamiento se genera un valor al azar de 32 bytes (`randomBytes`). Se guarda en el pedido, en una columna marcada `reservado`, y entra en el contenido como un campo más, `sal`. La huella sigue siendo el SHA-256 del JSON canónico: el [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) no cambia.
- Al confirmar y al mirar el pedido se usa el valor guardado. Un pedido nuevo lleva otro valor.
- Un pedido abierto antes de la migración no se puede confirmar: 409, se rechaza y se pide de nuevo.
- El valor no va a la auditoría, al evento, al log ni a una columna de otra tabla.
- Quien no puede leer los nombres tampoco lee el valor por la API. La nota lista cada ruta que devuelve el contenido y a qué roles.
- Quien tiene el contenido completo, con el valor, puede verificar la huella por su cuenta. La exportación con los reservados lo lleva.
- La verificación de un inventario ya congelado sin el valor da lo mismo que hoy.
- Test: con el contenido tapado y todos los nombres correctos, pero sin el valor, no se obtiene la huella. Test: el valor no aparece en ningún archivo exportado sin los reservados.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; Ley 25.326, arts. 4 y 9; REQ-BIE-005 y REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #574, 2026-12-28, por delegación. «Interpretación: validar con el asesor».

### Qué se hizo (2026-12-29)

- **El valor**: `nuevaSal` (`src/dominio/huella.ts`), `randomBytes(32)` siempre en hexadecimal en minúsculas. Se genera al pedir, se guarda en `bienes.pedidos_de_congelamiento.sal` y entra en el contenido como `sal`. El ADR 0017 no cambia.
- **Migración 0025** (`0025-valor-al-azar-del-inventario.sql`): agrega la columna, con su forma controlada y marcada `reservado`, y rehace dos funciones de la 0019. `pedido_de_congelamiento_se_responde` no deja cambiar el valor, borrarlo ni ponérselo a un pedido de antes, tampoco a la dueña de la base. `inventario_segun_su_pedido` exige que el contenido lleve el valor de su pedido. No toca ninguna fila.
- **Se usa el guardado** al mirar el pedido y al confirmarlo. Un pedido nuevo lleva otro.
- **Un pedido de antes**: al confirmar, 409 `pedido-sin-valor-al-azar`, que dice que se rechace o se retire y se pida de nuevo. Al mirarlo, `cambio` es `true`.
- **El error de la base**: PostgreSQL cita en `detail` los primeros 64 caracteres de cada columna de la fila que rechaza, y la API escribe ese error en el log. Alcanzaba para dejar el valor entero del pedido y casi todo el del contenido, donde `sal` queda primero. `sinCitarLaFila` (`src/aplicacion/comun.ts`) saca `detail` y `where` del error que sale de pedir, confirmar, rechazar y retirar. Quedan el mensaje, el código, la tabla y la restricción.
- OpenAPI y `SPEC.md` al día.

### Rutas que devuelven el contenido

| Ruta | Qué devuelve | Quién |
| --- | --- | --- |
| `GET /bienes/inventarios-iniciales/:id` | El contenido entero, con los nombres y el valor | `concesionario`, `subcontratista`, `operador` y `cnrt`, con la línea entera en su alcance |
| `GET /bienes/pedidos-de-congelamiento/:id`, abierto | Lo que se congelaría, con los nombres y el valor | Solo `concesionario`, de la empresa y con la línea entera |
| `GET /bienes/inventario/:id/linea-de-base` y los reclamos | Del contenido, solo la existencia, el estado y la versión del bien | Quien lee el bien |
| Listados, verificación, acta, comunicaciones, pedir, confirmar, rechazar y retirar | La huella; ni el contenido ni el valor | Según su permiso |
| `GET /bienes/informes-conjuntos/:id`, su cierre y su documento | Los mismos nombres, sin valor ni huella | Según su permiso |

El valor nunca sale sin los nombres. El test recorre 13 rutas con nueve usuarios y busca el valor en cada respuesta, también en las de error; y busca en el OpenAPI del módulo qué respuestas lo declaran: son las dos primeras. Ningún error de validación ni diferencia lleva parte del contenido: el 409 `contenido-cambiado` no dice qué cambió, y la verificación nombra columnas.

### Otras huellas del módulo

No se encontró otra que permita el mismo ataque:

- **Informe conjunto**: su contenido lleva los mismos nombres, pero no tiene huella, ni en la tabla, ni en la auditoría, ni en el evento (`src/aplicacion/informesConjuntos.ts`).
- **Relevamiento, observación, ocupación y reclamo**: no tienen huella de sus textos. La auditoría lleva el id del texto reservado (T1-499), que es al azar.
- **Auditoría encadenada**: la huella de cada registro se calcula sobre el registro, que ya no lleva esos textos y sale entero; no hay nada tapado que probar.
- **Fotos, PDF del acta y constancias**: es la huella de los bytes del archivo, que no se rearman a partir de un nombre.
- **Anexo importado** (`src/aplicacion/anexos.ts:156`): es la del texto de la planilla, que está en claro. El nombre del archivo, que es lo reservado, no entra.

### Límites

- **Los pedidos y los inventarios de antes** conservan su huella sin el valor, también en la auditoría y en los eventos: con esos se pueden probar nombres, y un pedido nuevo de la misma línea no lo corrige. Hoy no hay datos reales. La 0025 tiene que estar aplicada antes de cargarlos.
- **La base no exige el valor en un pedido nuevo**; lo exigen la aplicación, al confirmar, y el tipo de la tabla. Exigirlo en la base rompe `apps/worker/src/conciliarPdfsDelActa.test.ts`, que siembra un pedido por SQL sin él y es de otro paquete. Se puede cerrar en una tarea que toque los dos.
- **T1-509**: cuando el contenido salga en la exportación sin los reservados, su regla tiene que tapar también `sal`. Si sale, vuelve el ataque. Hoy el contenido entero queda afuera. `apps/worker` no se tocó.
- **Quien lee el contenido** recibe el valor y puede pasarlo. Ya tiene los nombres.
- **El log de PostgreSQL** también cita la fila que rechaza, y puede llevar los valores de una consulta si se lo configura así. Es de la instalación, no del módulo.
- `sinCitarLaFila` también saca el detalle de un error de la auditoría o del outbox en esas cuatro operaciones.

### Asserts existentes que cambiaron

- `src/http/pedidosDeCongelamiento.test.ts` (contenido cambiado): exigía que el pedido nuevo tuviera la huella que mostraba el viejo. Ahora la huella es otra, porque el valor lo es: exige que el contenido sea ese mismo salvo `sal`, que la huella sea la de ese contenido y que se congele eso.
- `src/http/inventarioDelInformeCerrado.test.ts`: exigía la huella de un contenido rearmado sin el valor. Ahora se rearma con él, y exige además su forma.
- `src/http/inventarioSinPedido.test.ts` (migrar no lo toca): exigía la fila del pedido idéntica. Ahora, idéntica salvo la columna nueva, y que esa sea nula.
- `src/db/migraciones.test.ts` (hasta la 0019): exigía los pedidos idénticos. Ahora, idénticos más `sal: null`.
- `src/db/textosDeLaAuditoria.test.ts`: la lista exacta de columnas reservadas suma `pedidos_de_congelamiento.sal`.

Sin cambiar asserts: `registrosAnteriores` e `inventarioSinPedido` corren sobre bases anteriores a la 0025, así que piden y congelan con `pedirComoAntes` y `congelarComoAntes`; y el test de guardar a mano pasa el valor del pedido.

### Verificación

Con Node 24, la base y el almacén reales, por separado: lint, tipos de todos los paquetes, límites y trazabilidad, sin errores; Vitest sobre `modulos/bienes`, todo en verde; `apps/api`, `apps/worker` y `modulos/red-ferroviaria/src/aplicacion` (79 archivos, 941 tests), todo en verde. En `apps/datos-de-prueba` fallan ocho tests «negativa» de `cargar.test.ts`, que exigen que el bucket `crm-pruebas-datos` no exista: en el MinIO compartido de esta máquina ya existe. Fallan igual sin este cambio.

Los tests nuevos (`src/http/huellaSinNombres.test.ts`, por ruta y atendidos con `crm_app`) se vieron fallar con el código de antes. Con el código hecho, tres cambios a propósito los volvieron a hacer fallar: dejar pasar el valor a la auditoría y al evento, no sacar el detalle del error, y usar un valor nuevo al confirmar.

`pnpm verificar` entero, con cobertura, y Playwright quedan para el CI. **No se hizo una revisión independiente** en contexto limpio: solo la de quien lo escribió.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** la huella que se imprime en el Acta de Toma de Posesión se calcula ahora sobre el inventario más un número al azar, distinto en cada pedido de congelamiento. Antes, quien tuviera la huella y los datos que no son reservados podía probar nombres de personas hasta acertar. El número se guarda reservado, no cambia más y lo ve solo quien ya puede ver los nombres. Un pedido hecho antes de este cambio no se puede confirmar: se rechaza y se pide de nuevo. Lo que ya estaba congelado queda igual y se verifica igual. Cambiaron comprobaciones de cinco tests que ya existían: `pedidosDeCongelamiento.test.ts` exigía que un pedido nuevo repitiera la huella del anterior y ahora exige el mismo contenido con otra huella; `inventarioDelInformeCerrado.test.ts` rearma la huella con el número; `inventarioSinPedido.test.ts` y `migraciones.test.ts` exigían que las filas viejas no cambiaran en nada y ahora admiten solo la columna nueva, vacía; y `textosDeLaAuditoria.test.ts` suma esa columna a la lista de las reservadas.
- **Por qué es sensible:** la huella queda impresa en el acta que firman las partes y en registros que no se corrigen. Si el cálculo estuviera mal, el inventario que define la línea de base de los dos primeros años no se podría comprobar. Si el número saliera junto con la huella, se podrían volver a probar nombres (Ley 25.326).
- **Qué mirar:** ¿está instalado este cambio antes de cargar los datos reales y de pedir el primer congelamiento? Quien tenga que comprobar la huella por su cuenta necesita el contenido completo, con el número: la exportación con los datos reservados lo lleva, y la que va sin ellos, no. ¿Está bien que quien reciba solo esta última no pueda comprobarla?
- **Si está mal:** antes de la primera toma de posesión se corrige y se pide de nuevo. Después no: la huella ya está impresa en el acta. Si se perdiera el número, la huella no se podría volver a calcular; está guardado en el pedido y dentro del inventario, y ninguno de los dos se puede cambiar ni borrar.
