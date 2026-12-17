---
id: T1-346
titulo: Sucesos: la conciliación de cargas de evidencia aísla el error de cada carga y avanza con un cursor, así las que fallan o quedan pendientes no frenan a las demás
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-SUC-010]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión de la PR #358 (T1-334), 2026-12-16, y de la sesión de revisión sobre la PR #362. `conciliarCargasDeEvidencia` (`modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.ts:236-259`) recorre las candidatas una por transacción, pero no aísla el error de cada una. Hay dos problemas:

- **Una excepción corta la corrida.** Si lanza algo fuera de la consulta al almacén, la excepción corta toda la corrida y las cargas que seguían no se miran. Puede lanzar `tomar` (`:121-133`), `tieneEvidencia` (`:177-179`) o `marcar` (`:143-175`: el insert de la marca o `auditar`). La falla del almacén no corta: `buscarEnElAlmacen` la devuelve como `{ tipo: "error" }` y `conciliarUna` (`:189-202`) deja la carga **`pendiente`, sin marca**, con un aviso en el log.
- **Inanición.** Una carga sin marca, sea porque lanzó (la transacción vuelve atrás) o porque quedó `pendiente`, sigue siendo candidata. `candidatas()` (`:92-115`) ordena por `iniciada_en` e `id`, con `limit(lote)` y sin cota inferior, así que la devuelve primera en cada corrida. Con un almacén que falla siempre para unas claves, o una carga que lanza siempre, las mismas cargas ocupan el lote en todas las corridas y las de atrás nunca se concilian.

## Criterio de aceptación

- **Error aislado por carga.** Una excepción al conciliar una carga no corta la corrida. Se registra en el log del worker con el id de la carga y sin datos personales, la transacción de esa carga vuelve atrás y la corrida sigue con la siguiente. El resultado la informa aparte (por ejemplo `conError: string[]`), sin confundirla con `fallidas` (marcadas) ni con `pendientes` (sin marca por falla del almacén). La señal de corte (`deps.senal`) se sigue respetando entre cargas.
- **Sin inanición, con cursor.** `candidatas()` toma una cota inferior `(iniciada_en, id)` y devuelve las cargas estrictamente posteriores. La corrida avanza el cursor con cada carga que mira, sea cual sea su desenlace (pendiente, con error o ya resuelta). El cursor se guarda entre corridas y vuelve al principio cuando una corrida llega al final sin llenar el lote. Así, las cargas que quedan pendientes o con error vuelven a mirarse en la vuelta siguiente, pero no ocupan el lote de las de atrás. Dónde se guarda el cursor (una tabla de una fila del módulo, con su migración, o el estado de la tarea del worker si `@crm/worker` lo ofrece) se anota en Notas, eligiendo lo más simple y reversible.
- **Tests `REQ-SUC-010` nuevos en `src/aplicacion/conciliacionDeCargasDeEvidencia.test.ts`**, contra PostgreSQL real. Los dos fallan con el código de hoy:
  - **Corte de la corrida.** Hay tres candidatas y la conciliación de la segunda lanza **fuera de la consulta al almacén**, por ejemplo con un trigger del test sobre `sucesos.conciliaciones_de_cargas_de_evidencia` que lanza para su `carga_id`, o con una falla de `auditar`. La primera y la tercera quedan conciliadas. La segunda queda sin marca y figura en el resultado como error.
  - **Inanición.** Con `lote = N`, hay N+1 cargas. La primera en el orden queda siempre `pendiente` (un almacén que lanza solo para su clave). En corridas sucesivas, la última igual se concilia, y la primera sigue sin marca y se vuelve a mirar.
- Sin cambiar asserts de tests existentes. Si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #358 (T1-334), 2026-12-16, hallazgo bajo; sesión de revisión sobre la PR #362 (T1-345), 2026-12-17, hallazgo medio sobre esta tarea (el estado tras una falla del almacén y el cursor).
- Técnico 8.3.4 (conciliación de cargas), como T1-334.
- Código leído en `origin/desarrollo` (`b7194b5`): `modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.ts` y su test; `modulos/sucesos/src/worker.ts`.

## Notas

- Creada el 2026-12-17 por [T1-345](T1-345-plan-seguimientos-de-las-pr-356-a-361.md).
- **Automática:** la aplicación del módulo, tests nuevos y, si el cursor va en una tabla, una migración del módulo; sin cambiar asserts ni tocar otro módulo.
- **Plan (2026-12-17, agente):** (1) tests `REQ-SUC-010` de la excepción y de la inanición, rojos con el código de hoy; (2) `try` por carga con `conError` y log; (3) cursor persistente con migración 0026; (4) verificar, revisión y PR.
- **Hecho (2026-12-17):**
  - `conciliarCargasDeEvidencia` envuelve la transacción de cada carga en un `try`: si lanza (al tomarla, marcarla o auditarla), esa transacción vuelve atrás, la carga va a `conError` (aparte de `fallidas` y `pendientes`) y al `warn` del log con su id, el nombre, el mensaje y el SQLSTATE del error (sin la clave, el contenido ni el `detail` de PostgreSQL), y la corrida sigue. La señal se sigue mirando entre cargas.
  - **Dónde va el cursor:** en una tabla de una sola fila del módulo, `sucesos.cursor_de_la_conciliacion_de_cargas` (migración `0026-cursor-de-la-conciliacion-de-cargas.sql`, select/insert/update para crm_app, que el worker hereda por el ADR 0018). `@crm/worker` no ofrece estado por tarea y un módulo no importa una app. Es lo más simple y reversible: borrar la tabla solo hace que la conciliación recorra desde el principio. Guarda el id de la última carga mirada; `candidatas()` compara `(iniciada_en, id)` contra la fila de esa carga en la base (sin copiar la hora a JS, que perdería los microsegundos). Sin clave foránea: su chequeo pide `for key share` sobre la carga y mover el cursor a una carga bloqueada por la transacción de su evidencia esperaría a esa transacción (lo mostró el test existente de `skip locked`).
  - Como toda tabla del esquema `sucesos` (REQ-SUC-016, test de `db/expediente.test.ts`), el cursor lleva `conservar_hasta` (sin vencimiento, `infinity`) y rechaza el borrado: la fila se reusa. La exportación por alcance exige un filtro por tabla: en `src/aplicacion/exportacion.ts` va como estado técnico (`TECNICAS`) con la condición `NADA` (no es de ningún suceso ni línea), como manda el patrón del candado `verificaciones_del_expediente`. Además de lo que indicaba la sesión principal, se tocaron `src/db/esquema.ts` (el tipo de la tabla) y `src/aplicacion/exportacion.ts` (el filtro): sin ellos fallaban los tests existentes de la exportación y del esquema. Ninguna PR abierta del módulo toca esos dos archivos en esas líneas.
  - El cursor avanza, fuera de la transacción de la carga, con cada carga mirada (pendiente, con error, marcada o ya resuelta), y vuelve al principio (`null`) cuando la corrida llega al final sin llenar el lote; si la corta la señal, queda donde estaba. Con el lote por omisión (500) y menos candidatas, cada corrida vuelve al principio, como antes.
  - Consecuencia aceptada: la carga en la que quedó el cursor se vuelve a mirar en la vuelta siguiente, no en la corrida que sigue (el test de inanición lo muestra con dos corridas al final).
  - Tests nuevos en `src/aplicacion/conciliacionDeCargasDeEvidencia.test.ts`: la excepción en la segunda de tres cargas (trigger del test sobre la marca de su `carga_id`) y la inanición con `lote: 1` y dos cargas (el almacén lanza siempre para la primera). Los dos fallaban antes del cambio. Ningún assert existente cambió; el helper `conciliar` del test suma la opción `lote`.
  - `docs/arquitectura.md`: el patrón nuevo (error aislado por registro y cursor entre corridas) con su ejemplo.
  - Revisión: la sesión no tiene herramienta de subagentes, así que la revisión con el rol de `revisor-codigo` y `revisor-seguridad` la hizo el mismo agente sobre el diff; sin problemas críticos ni altos (detalle en la PR).
- **Corrección de la revisión (2026-12-17, hallazgos bajos sobre la cota del cursor):** la cota `not exists (… where (c.iniciada_en, c.id) <= (k.iniciada_en, k.id))` no era sargable: quedaba como filtro del anti join y el índice `cargas_de_evidencia_por_hora` (0022) se recorría desde la primera carga. Ahora `leerElCursor()` lee el cursor en una consulta aparte (la hora de su carga como texto, para no perder los microsegundos; un id que no está cuenta como el principio) y `candidatas()` recibe la cota como parámetros escalares, `(c.iniciada_en, c.id) > ($1::timestamptz, $2)`, omitida si el cursor es nulo: es condición de índice. Test nuevo `REQ-SUC-010: la cota del cursor es escalar y entra en el índice por hora…`: anota la consulta compilada de las candidatas con un plugin de Kysely y pide su plan (sin seq scan, bitmap ni sort, para que con pocas filas recorra el índice por hora); exige `ROW(iniciada_en, id) >` en el `Index Cond`. Fallaba antes del arreglo (el `Index Cond` era solo `iniciada_en < …`). Queda fuera, como dice el hallazgo, el anti join contra las marcas que ya estaba antes (por ejemplo, un índice parcial de las cargas pendientes): sería otra tarea.
