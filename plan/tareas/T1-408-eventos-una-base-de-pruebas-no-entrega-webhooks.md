---
id: T1-408
titulo: Eventos: una base de pruebas no entrega webhooks
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-402]
requisitos: []
requiere_humano: true
---

## Objetivo

Los datos de prueba publican sus eventos en el outbox como cualquier otro. Si alguien crea una suscripción sobre esa base, el despachador manda afuera accidentes y comunicaciones que no existieron.

## Criterio de aceptación

- Con la marca `entorno=pruebas`, el despachador no hace ningún pedido HTTP a una suscripción externa. Los suscriptores internos siguen recibiendo los eventos.
- Si la marca existe y no se puede leer, tampoco entrega. Sin la marca, entrega como hoy.
- Lo que no se entregó queda registrado con su motivo, no como entregado, y no se acumula en reintentos.
- El worker (`crm_worker`) puede leer la marca de una base de pruebas. Un test de punta a punta con un destino HTTP comprueba que no llega nada.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Notas

- **Sensible:** decide qué sale del sistema. Lo pidió la sesión de revisión en la PR #429, 2026-12-24.
- «Sin la marca, entrega como hoy» se acepta porque producción siempre tiene su marca: sin ella no arranca la API (T1-385) y, cuando entre T1-386, tampoco el worker.
- Si el permiso de `crm_worker` obliga a tocar `apps/datos-de-prueba`, va antes, en su propia tarea.
- **Plan y cómo quedó:** `plataforma/eventos/src/marca.ts` lee `datos_de_prueba.marca` y `entregar` lo consulta antes de cada pedido HTTP. En una base de pruebas la entrega queda `no_realizada`, un estado final. Con una marca dudosa queda `retenida`. El motivo va en `ultimo_error`. No hizo falta un permiso nuevo ni tocar `apps/datos-de-prueba` o `apps/worker`: el barrido de retenidas arranca con `iniciar`, que el worker ya llama.
- **Decisión de la sesión de revisión, por delegación (2026-12-24):** con una marca dudosa los avisos se retienen y salen cuando la marca vuelve a decir `produccion`. Motivo: un permiso mal puesto no puede descartar avisos reales. Antes quedaban `no_realizada` para siempre.
- **Cómo salen las retenidas:** `reencolarRetenidas` las encola solas al leer `produccion`, por lotes, en el orden de los eventos y en la misma transacción que el trabajo de pg-boss. Pasan a `reencolada`, un estado propio: `entregar` vuelve a mirar la marca y no las envía si está ausente, ni después de un reinicio. Si se lee `pruebas`, quedan `no_realizada`. Los intentos hechos se conservan y la política de reintentos arranca completa.
- **Por qué `reencolada` es un estado y no una columna:** una columna que el worker lea y escriba pide permisos nuevos, y `permisosDelWorker.test.ts`, anterior a esta tarea, tiene la lista cerrada. Los intentos previos viajan en el trabajo de pg-boss (`intentosPrevios`).
- **Cuándo se lee la marca:** en cada entrega, no al arrancar. Así alcanza a las suscripciones que ya existían, a las entregas y reintentos ya encolados y a una marca puesta con el worker andando. Cuesta una lectura corta a la base por entrega.
- **Si la marca aparece o cambia con el proceso andando:** desde la entrega siguiente no sale nada. Si el proceso leyó `pruebas`, no envía más hasta reiniciarlo, aunque la marca se borre o cambie: lo nuevo y las retenidas de antes quedan `no_realizada`, porque la base era de pruebas. Si leyó una marca dudosa, vuelve a enviar solo cuando lee `produccion`. Es memoria de cada proceso y nace con la primera lectura de la marca: después de reiniciar, una base a la que le borraron la marca vuelve a enviar lo que nunca se retuvo.
- **Qué es dudoso:** no se puede leer (permiso o columna que falta), está vacía, tiene un valor que no es exactamente `pruebas` ni `produccion`, o tiene más de una fila; si alguna dice `pruebas`, cuenta como base de pruebas. No sale nada y se avisa por `alFallar`, que el worker manda al log, una vez por motivo y sin URLs ni datos del evento. También se avisa si hay retenidas y la marca no está.
- **Si la lectura falla por otra causa o pasa de 3 s:** tampoco sale nada, pero cuenta como un intento con falla transitoria. Se reintenta y, al agotar los intentos, queda `fallida` con ese motivo.
- **Migración `0005-entregas-no-realizadas.sql`:** solo agrega los tres estados al control de la columna. Un test comprueba con `xmin` y `ctid` que no reescribe ni borra filas.
- **Suscripción pausada mientras esperaba:** la entrega sigue `retenida` hasta que se reactive, también si la pausan después de reencolarla. Lo encontraron los dos revisores aparte: la retención no tiene límite de tiempo, y al corregir la marca habrían salido datos reales a un receptor dado de baja. Una `pendiente` que nunca se retuvo no cambia: la pausa no corta sus reintentos, como antes de esta PR. Va en [T1-437](T1-437-eventos-con-la-suscripcion-pausada-no-sale-ningun-envio.md).
- **Límite aceptado por la sesión de revisión (2026-12-24):** si una entrega se retiene dos veces y el proceso se corta justo entre guardar el estado y cerrar el trabajo, quedan dos trabajos. Si corren a la vez, el receptor puede recibir el aviso dos veces, con el mismo `x-crm-entrega`. **Ya no rige:** lo quitó [T1-437](T1-437-eventos-con-la-suscripcion-pausada-no-sale-ningun-envio.md) (PR #458), que cierra el trabajo en la misma transacción que el estado.
- **Lo que no cubre:** un pedido HTTP que ya había salido cuando aparece la marca no se frena. No hay herramienta para volver a enviar una entrega `no_realizada`. Si la marca de producción se borra, las retenidas esperan hasta que alguien la vuelva a poner. Solo se frenan los webhooks de `plataforma/eventos`.
- **Tests** (`plataforma/eventos/src/marca.test.ts`): como `crm_worker`, con pg-boss y un destino HTTP local. La marca la crea el test con su propio SQL, no la carga real, porque ningún paquete puede depender de `apps/datos-de-prueba`. No cambió ningún test anterior a esta PR. Los de esta misma PR que exigían `no_realizada` con una marca dudosa ahora exigen `retenida`, por la decisión de arriba, y el que decía que lo no realizado no sale después se reemplazó por los de «entregas retenidas». Los de la corrección se vieron en rojo con el código anterior, y las protecciones (bloqueo, transacción, marca exigida, intentos previos) también quitándolas de a una.
- **Verificación local:** lint, tipos de todo el repo, límites, trazabilidad y los tests de `plataforma/eventos` y `apps/worker`. La corrida completa con cobertura queda para el CI.
- **Revisión:** la de código, con la skill `code-review` en contexto aparte, dos vueltas. Se corrigieron dos problemas: una falla pasajera al leer la marca podía dejar la entrega `pendiente` para siempre, y la lectura no tenía tope de tiempo. El tercero, que una marca ilegible en producción descarta entregas reales, se resolvió después reteniéndolas (decisión del 2026-12-24). La corrección del tope de tiempo no se volvió a revisar aparte. La de seguridad la hizo la misma sesión que escribió el código, con la lista del rol `revisor-seguridad`: no había forma de lanzarlo aparte. La corrección que retiene las entregas (2026-12-24) la releyó solo la sesión que la escribió: falta su revisión aparte.
- **Revisión de la corrección, 2026-12-24:** código y seguridad, en contexto aparte, sobre 4467f1b. Sin hallazgos críticos ni altos; el de la suscripción pausada se corrigió en esta PR, con su test visto en rojo.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** los avisos automáticos a sistemas externos (webhooks) no salen si la base está marcada como de pruebas, y quedan registrados como no realizados, con el motivo. Si la marca es dudosa, quedan retenidos y salen solos cuando la marca vuelve a decir `produccion`, salvo los de un receptor pausado, que esperan a que se reactive.
- **Por qué es sensible:** decide qué sale del sistema. Antes, una base de pruebas con una suscripción cargada mandaba afuera accidentes que no existieron. Ahora, en producción, una marca ilegible o mal escrita demora los avisos reales hasta que alguien la corrige.
- **Qué mirar:** ¿se acepta que los avisos retenidos salgan tarde, todos juntos, cuando se corrige la marca?
- **Si está mal:** se quita el reencolado automático y las retenidas quedan en la base, con su motivo, hasta que una persona decida cuáles enviar. Lo que ya salió no se puede recuperar. Mientras tanto, los avisos retenidos se ven por su estado y hay un error en el log.
