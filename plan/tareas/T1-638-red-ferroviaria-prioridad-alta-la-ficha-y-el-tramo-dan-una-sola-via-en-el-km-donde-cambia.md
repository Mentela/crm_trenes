---
id: T1-638
titulo: Red ferroviaria: prioridad alta: la ficha y el tramo dan el valor menor en el km donde cambia la vía
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T2-01]
requisitos: [REQ-RED-010]
requiere_humano: true
---

## Objetivo

En el km donde la vía pasa de doble a única, o al revés, `GET /red/ficha` y el método `tramo` del puerto listan juntos el segmento que termina y el que empieza. Quien lea de ahí la velocidad o la carga por eje puede tomar la mayor. [T2-01](T2-01-red-ferroviaria-velocidad-y-carga-vigentes.md) ya lo resolvió para `velocidadVigente`; falta el resto.

## Criterio de aceptación

- En ese km, las cuatro capas de `GET /red/ficha` y del método `tramo` no dejan tomar el valor mayor: dan, por vía y por capa, el menor de los dos segmentos, y si uno no tiene dato, el que tiene. Es la misma regla que `velocidadVigente` (tests REQ-RED-010, por la ruta y por el puerto: de doble a única y de única a doble, con la velocidad mayor de cada lado).
- Con vía doble en los dos lados, siguen saliendo las dos vías (test).
- `atributosALaFecha` (`modulos/red-ferroviaria/src/aplicacion/capas.ts`) usa la misma función: con `via` y sin ella contesta por la misma regla (test).
- La regla queda escrita una sola vez en el dominio, y la usa también `velocidadVigente`. Los huecos de cobertura (REQ-RED-008) no cambian (test).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-010; técnico anexo III y 25.3.7.9
- `modulos/red-ferroviaria/src/dominio/capas.ts:307` (`atributosEn`) y `modulos/red-ferroviaria/src/consultas.ts:94`, `:119` y `:150`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: de la velocidad de la vía depende la seguridad de la circulación.
- Pedida por la sesión de revisión en la PR #625, 2026-12-30. **Va antes de que tráfico use la velocidad:** la primera es [T2-09](T2-09-trafico-surcos-diagramas-y-horarios.md), que la suma a `depende`.
- **La regla del menor** la decidió la sesión de revisión el 2026-12-30: con «lo que empieza ahí», un tren que va hacia los km menores entraba a un tramo de 30 km/h con el dato de 90.
- **Por qué pasa:** `atributosEn` resuelve cada vía por separado, así que la doble que termina y la única que empieza salen las dos.
- Hoy usan `tramo` bienes y sucesos, para ubicar por ramal y km. Si un test de ellos exige los dos segmentos, se dice y no se cambia acá.
- **Qué se hizo:** la regla quedó en una sola función, `segmentosDelKm` (`src/dominio/capas.ts`). La usan `GET /red/ficha`, `ficha` y `tramo` del puerto, `atributosALaFecha` y `velocidadVigente`. Es la que T2-01 tenía en `pedazosDelKm`, que se borró. No hay cambios en la base ni en la forma de las respuestas.
- **Qué cambia para quien lee:**
  - En el km que comparten dos segmentos salen un renglón, o dos si las vías tienen valores distintos. Antes podían salir tres.
  - Si el menor es de la vía única en una mano y de la doble en la otra, el segmento de vía única sale con la vía en la que vale, `ascendente` por ejemplo, con su `segmentoId` y sus km. Con `unica`, quien buscaba la descendente podía tomar el valor mayor.
  - La regla vale en todo km que comparten dos segmentos, también si no cambia la cantidad de vías, porque es la de `velocidadVigente`.
  - Donde termina la concesión cuenta solo el lado del tramo que rige, también como en `velocidadVigente`. En un km que no es de ningún tramo cuentan los dos lados.
- **Decisiones tomadas, por lo conservador:**
  - **La clase de vía** trae tres datos. El menor es el segmento con la actual menor, que es la que corresponde a la velocidad; si es la misma, el de la recibida, y después el de la exigida. Sale el segmento entero, para no armar una clase que no está cargada: la exigida, o la meta, puede ser mayor que la del otro lado. Si al elegido le falta la recibida o la exigida, sale sin ese dato aunque el otro lado lo tenga (lo señaló la revisión independiente).
  - **La zona de vía**, la cuarta capa que lee la ficha, no tiene un valor menor ni va por vía: ya salía una sola, la que empieza ahí, y no cambia.
  - La superestructura, la intervención y el régimen, que da solo `atributosALaFecha`, tampoco tienen menor: en cada vía va el que empieza ahí.
- **Un assert existente cambia:** `src/dominio/capas.test.ts`, «la consulta por ramal y km devuelve el valor de cada capa…». En el km 10, entre 30 y 45 km/h de vía única, exigía el que empieza ahí (45); exige el menor (30). Es la regla que pide esta tarea. Los demás tests existentes no se tocaron.
- **Quién usa la ficha y `tramo`:** bienes y sucesos leen de `tramo` la ubicación, no estas capas, y ninguno de sus tests exige los dos segmentos. La pantalla de la ficha muestra los renglones que llegan y no se tocó.
- **Tests primero:** se corrieron sin el código y fallaron los de `src/http/kmDondeCambiaLaVia.test.ts` (por la ruta y por el puerto, con `crm_app`) y los de la clase en `capas.test.ts`. El de los huecos de cobertura ya pasaba y queda como control. El del empate se escribió después: se vio fallar al cambiar esa parte de la regla. También se quitó la regla del fin de la concesión y fallan sus tests.
- **Qué queda afuera:** el redondeo cuando una remedición cambia el largo y las precauciones registradas tarde van en otra tarea de red.
- **Verificación:** con Node 24 y dos procesos: lint, tipos (del módulo y de los que lo usan), límites y trazabilidad en verde. Enteros: `modulos/red-ferroviaria` 1806 tests, `modulos/bienes` 1179, `modulos/sucesos` 2533, `apps/api` 406 y `apps/worker` 491; todos pasan. Una primera corrida de `modulos/red-ferroviaria` se cortó porque se reinició la base, y se repitió entera. La corrida de todo el repo queda para el CI.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** En el km donde la vía pasa de doble a única, o al revés, la ficha de una ubicación mostraba juntos el segmento que termina y el que empieza, y se podía tomar la velocidad mayor. Ahora da, en cada vía, el menor de los dos valores de velocidad, de carga por eje y de clase de vía. Si uno de los dos no tiene dato, da el que tiene. Es la misma regla que ya usaba la consulta de velocidad vigente, escrita una sola vez, y vale en todo km que comparten dos segmentos. Donde termina la concesión cuenta solo el tramo que sigue siendo de ella. Cambió un test que ya estaba, `capas.test.ts`: entre un segmento de 30 km/h y otro de 45, exigía 45 en el km que comparten, y ahora exige 30.
- **Por qué es sensible:** De la velocidad y la carga por eje de la vía depende la seguridad de la circulación, y tráfico va a armar los horarios con estos datos. Aumentarlas sin cumplir los requisitos se multa con 10.000 UP (anexo IV 5.2).
- **Qué mirar:** ¿Está bien que en ese km se use siempre el valor menor de los dos lados, en cada vía? En la clase de vía se elige el lado con la clase actual menor y se muestra entero, así que la clase exigida que aparece puede ser mayor que la del otro lado, o faltar aunque el otro lado la tenga. ¿Está bien así? Si uno de los lados no tiene dato se muestra el que tiene: ¿alcanza, o tendría que avisar que falta el otro?
- **Si está mal:** Un tren podría planificarse a más velocidad, o con más carga, que la que admite uno de los dos lados, o ir más despacio de lo necesario en ese punto. Se corrige la regla en un solo lugar. No toca datos guardados.
