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
- **Plan y cómo quedó:** `plataforma/eventos/src/marca.ts` lee `datos_de_prueba.marca` y `entregar` lo consulta antes de cada pedido HTTP. Si no se puede enviar, la entrega queda `no_realizada`, un estado nuevo y final, con el motivo en `ultimo_error`. No hizo falta un permiso nuevo ni tocar `apps/datos-de-prueba` o `apps/worker`.
- **Cuándo se lee la marca:** en cada entrega, no al arrancar. Así alcanza a las suscripciones que ya existían, a las entregas y reintentos ya encolados y a una marca puesta con el worker andando. Cuesta una lectura corta a la base por entrega.
- **Si la marca aparece o cambia con el proceso andando:** desde la entrega siguiente no sale nada. Si el proceso leyó `pruebas`, no envía más hasta reiniciarlo, aunque la marca se borre o pase a `produccion`. Si leyó una marca dudosa, vuelve a enviar solo cuando lee `produccion`. Es memoria de cada proceso y nace con la primera entrega que lee la marca: después de reiniciar, una base a la que le borraron la marca vuelve a enviar.
- **Qué es dudoso:** no se puede leer (permiso o columna que falta), está vacía, tiene más de una fila o un valor que no es exactamente `pruebas` ni `produccion`. No sale nada y se avisa por `alFallar`, que el worker manda al log, una vez por motivo.
- **Si la lectura falla por otra causa o pasa de 3 s:** tampoco sale nada, pero cuenta como un intento con falla transitoria. Se reintenta y, al agotar los intentos, queda `fallida` con ese motivo.
- **Migración `0005-entregas-no-realizadas.sql`:** solo agrega el estado al control de la columna. Un test comprueba con `xmin` y `ctid` que no reescribe ni borra filas.
- **Lo que no cubre:** un pedido HTTP que ya había salido cuando aparece la marca no se frena. No hay herramienta para volver a enviar una entrega `no_realizada`: si en producción la marca queda ilegible, las entregas de ese rato se pierden para el destino y quedan listadas con su motivo. Solo se frenan los webhooks de `plataforma/eventos`.
- **Tests** (`plataforma/eventos/src/marca.test.ts`): como `crm_worker`, con pg-boss y un destino HTTP local. La marca la crea el test con su propio SQL, no la carga real, porque ningún paquete puede depender de `apps/datos-de-prueba`. No cambió ningún test existente.
- **Verificación local:** lint, tipos de todo el repo, límites, trazabilidad y los tests de `plataforma/eventos` y `apps/worker`. La corrida completa con cobertura queda para el CI.
- **Revisión:** la de código, con la skill `code-review` en contexto aparte, dos vueltas. Se corrigieron dos problemas: una falla pasajera al leer la marca podía dejar la entrega `pendiente` para siempre, y la lectura no tenía tope de tiempo. El tercero, que una marca ilegible en producción descarta entregas reales, es lo que pide el criterio y queda en la pregunta de abajo. La corrección del tope de tiempo no se volvió a revisar aparte. La de seguridad la hizo la misma sesión que escribió el código, con la lista del rol `revisor-seguridad`: no había forma de lanzarlo aparte.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** los avisos automáticos a sistemas externos (webhooks) no salen si la base está marcada como de pruebas o si su marca es dudosa. Cada uno queda registrado como no realizado, con el motivo, y no se reintenta.
- **Por qué es sensible:** decide qué sale del sistema. Antes, una base de pruebas con una suscripción cargada mandaba afuera accidentes que no existieron. Ahora, en producción, una marca ilegible o mal escrita frena los avisos reales.
- **Qué mirar:** si en producción la marca queda ilegible un rato, ¿está bien que los avisos de ese rato no se envíen después, y solo queden registrados y con un error en el log?
- **Si está mal:** se deja pendiente la entrega cuando la marca es dudosa, y se descarta solo con la marca de pruebas. Las que ya quedaron no realizadas se identifican por su estado y su motivo, y habría que volver a encolarlas a mano.
