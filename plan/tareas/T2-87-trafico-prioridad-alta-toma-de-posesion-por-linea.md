---
id: T2-87
titulo: Tráfico: prioridad alta: hora de la toma de posesión de cada línea
etapa: 2
modulo: modulos/trafico
estado: hecha
depende: [T1-388]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

Cada línea tiene un solo instante de toma de posesión. Separa la circulación propia de la de BCyL (contrato 5.5.2). La fecha ya está en el acta confirmada de red; falta la hora.

## Criterio de aceptación

- **Manda el acta confirmada de red, leída por el puerto `leerActaConfirmada`** (T1-453, como bienes), sin suscriptor ni copia: un suscriptor nuevo no recibe lo que ya se despachó, y el acta confirmada no cambia. Se lee **una sola vez, al fijar la hora**, en READ COMMITTED: candado propio, `leerActaConfirmada`, comparar y recién ahí escribir y auditar. Nunca por circulación.
- Sin acta confirmada, 409. Con otra fecha que la del acta, 409. Sin el puerto, falla cerrado: nunca se lee como «sin acta». Las rutas nuevas se montan solo si el plugin recibe el puerto. Con test de cada caso (REQ-TRA-001).
- El pliego no da la hora. La carga la concesionaria con su respaldo, y no se completa sola: ni con 00:00 ni con la de la configuración. «Interpretación: validar con el asesor».
- **La confirma otra persona,** como el acta: quien la cargó no la confirma (test de 403 con la misma persona). Exige el rol `concesionario` y que la empresa sea la concesionaria: un operador, un subcontratista y un `concesionario` de otra empresa reciben 403 (tests).
- Una fila por línea. Se cambia con motivo, con historial y con la misma confirmación de otra persona.
- La referencia del acta queda guardada con la fecha y la hora. Una función del dominio dice si un hecho es anterior o posterior a la toma de posesión por la hora **del hecho**, no la de carga; la usa T2-05.
- Si la hora no coincide con `CONCESION_TOMA_DE_POSESION`, manda el acta con su hora en tráfico y la diferencia se informa sin bloquear.
- Cada colección con escrituras por id tiene su GET por id con `linea`: sin él, el modo degradado podría no cortarla.
- Deja REQ-TRA-001 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-28.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Contrato 5.5.2 y 7.1.1; técnico 9.1.1 a 9.1.3
- ADR 0001 y 0009 §2

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md), que no cerraba tocando solo tráfico.
- No toca `apps/api` ni los datos de prueba: el puerto lo conectan [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md) y [T2-90](T2-90-datos-de-prueba-conectar-la-toma-de-posesion-de-trafico.md).
- **Plan seguido:** primero los tests, en rojo; migración `0004-toma-de-posesion-por-linea.sql`; reglas en `src/dominio/tomaDePosesion.ts`; caso de uso en `src/aplicacion/tomaDePosesion.ts`; rutas en `src/http/tomaDePosesion.ts`.
- **Hecha (2026-12-30, corrida autónoma).** Una persona de la concesionaria carga la hora con su respaldo y otra la confirma: recién ahí rige. Se descarta con motivo, también quien la cargó. Cambiarla exige motivo y la misma confirmación.
  - `trafico.pedidos_de_toma_de_posesion`: cada hora cargada. Las confirmadas, con su versión, son el historial.
  - `trafico.tomas_de_posesion`: la que rige, una fila por línea. La base exige que sea idéntica a un pedido confirmado por otra persona y que suba una versión por vez.
  - Rutas: `GET /trafico/tomas-de-posesion` y `/:id`; `GET` y `POST /trafico/pedidos-de-toma-de-posesion`, `GET /:id`, `POST /:id/confirmacion` y `/:id/descarte`. Dos colecciones, dos recursos (`trafico.toma-de-posesion` y `trafico.pedido-de-toma-de-posesion`), cada una con su GET por id con `linea`.
  - Eventos: `trafico.toma-de-posesion-cargada`, `-fijada` y `-descartada`, versión 1.
- **Cuándo se lee el acta:** una sola vez, al cargar la hora, con el orden que pide la tarea. Confirmar no la vuelve a leer: el acta confirmada no cambia, y la base no deja que rija otra cosa que lo cargado. Un test cuenta una sola lectura en todo el recorrido.
- **Para T2-89 y T2-90:** el plugin no recibe solo la lectura del acta. Recibe `tomaDePosesion: { actaDeLaRed, concesion: { empresa, tomaDePosesion } }`:
  - `actaDeLaRed`: `leerActaConfirmada` de `@crm/red-ferroviaria/consultas`, el mismo puerto que bienes.
  - `concesion.empresa`: la empresa concesionaria, para el 403 a un `concesionario` de otra empresa.
  - `concesion.tomaDePosesion`: el instante (`Date`) de `CONCESION_TOMA_DE_POSESION`, para informar la diferencia.
  - Sin ese dato, las rutas no se montan y los casos de uso responden 503.
  - Son dos colecciones con dos recursos distintos, y hay **una ruta de descarte** que la tarea no nombraba: `POST /trafico/pedidos-de-toma-de-posesion/:id/descarte`, con motivo. Sin ella, una hora mal cargada y sin confirmar trabaría la línea. El control de recursos de T2-89 la tiene que cubrir.
- **Para T2-05:** `respectoDeLaToma(hecho, tomaDePosesion)` da `anterior` o `posterior`. **Un hecho en el mismo instante de la toma cuenta como posterior:** el sistema rige «a partir de» la toma de posesión (técnico 9.1.3).
- **Lo que llega antes de fijar la hora** (decisión de la sesión de revisión, 2026-12-30): se guarda como «pendiente de la toma de posesión», con la hora del hecho y la de carga. Al fijarla, lo posterior pasa a ser propio y lo anterior queda de BCyL. Lo implementa T2-05.
- **Decisiones tomadas, por lo conservador:**
  - **El respaldo es un texto que nombra el documento, no un archivo adjunto:** el PDF del acta ya está en la red y la tarea no pide otro.
  - Al cargar, el 403 sale antes que el 404 y que mirar el cuerpo. Por id, primero el 404 fuera del alcance y después el 403.
  - Respaldo y motivos van en claro y la ayuda del campo pide no nombrar personas (`plan/decisiones.md`, 2026-12-25).
- **La diferencia con la configuración va solo en las respuestas HTTP** (hallazgo de la revisión, 2026-12-30). Antes iba también en la auditoría, calculada con la configuración del momento: si `CONCESION_TOMA_DE_POSESION` cambiaba entre la carga y la confirmación, la cadena mostraba un cambio que nadie hizo. Ahora la auditoría lleva solo lo guardado; no quedó ningún otro dato que dependa de la configuración. Un test cambia la configuración entre la carga y la respuesta, y exige que cada «antes» sea el «despues» anterior: se vio en rojo.
- **Qué queda sin cubrir:** las rutas no se montan hasta T2-89, y las piezas reales de tráfico y la red juntas se prueban ahí: acá la red es una tabla de prueba con su candado, porque un módulo no importa la implementación de otro. No hay pantalla. El 409 por circulaciones propias anteriores a la hora nueva es de T2-05. REQ-TRA-001 queda `en-curso`: lo pasa a `hecho` T2-28.
- **Asserts existentes:** ninguno de los que ya estaban en `desarrollo` cambió. Cuatro de esta misma tarea, en `src/http/tomaDePosesion.test.ts`, exigían que la auditoría tuviera la respuesta entera y ahora exigen la respuesta sin `diferenciaConLaConfiguracion`. En `src/http/plugin.test.ts` se agregó un test; la lista de rutas sin el puerto es la misma.
- **Verificación, con Node 24:** lint, tipos, límites y trazabilidad en verde; `modulos/trafico`, `apps/api` y `apps/worker` en verde (973 tests, 163 de tráfico), los dos últimos sin tocarlos. Se rompieron a propósito diez reglas, de a una, y cada una hizo fallar un test: auditar antes de leer la red, los dos candados, la otra persona, el rol, la empresa concesionaria, el 503 sin el puerto, la fecha del acta, el borde del instante y el motivo del cambio. La corrida completa queda para el CI. `/delta4c-dev:revision` no se pudo correr: no estaba disponible en esta sesión.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Cada línea puede tener fijada la hora exacta de su toma de posesión. La fecha tiene que ser la del acta que ya confirmó la red. La hora la carga una persona de la concesionaria, nombrando el documento que la respalda, y la confirma otra. Se puede descartar antes de confirmarla, con motivo. Se puede cambiar, con motivo y otra vez entre dos personas, y queda el historial. El sistema nunca la completa solo. Todavía no se usa: las rutas se conectan en otra tarea.
- **Por qué es sensible:** Esa hora separa lo que responde el concesionario de lo que responde BCyL (contrato 5.5.2). De ella va a depender qué circulaciones cuentan como propias.
- **Qué mirar:** El pliego no dice la hora ni qué documento la prueba. Se pide un texto que nombre el documento, sin adjuntarlo. ¿Alcanza? Un hecho en el mismo instante de la toma cuenta como del concesionario. ¿Está bien? Lo que llegue antes de fijar la hora se va a guardar como «pendiente de la toma de posesión» y, al fijarla, lo posterior pasa a ser propio y lo anterior queda de BCyL (lo hace T2-05). Interpretación: validar con el asesor.
- **Si está mal:** Un hecho del día de la toma de posesión podría quedar del lado equivocado. La hora se corrige con motivo y otra persona, y el historial muestra la anterior. La fecha no se corrige acá: es la del acta.
