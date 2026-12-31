---
id: T1-655
titulo: API: una segunda señal no corta el apagado sin dejar la causa
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-636, T1-654]
requisitos: []
requiere_humano: true
---

## Objetivo

El `start` de la API usa `tsx`. Si llega una segunda señal, o un SIGTERM mientras la API espera para escribir una falla, `tsx` la mata: se pierde lo pendiente del log y no queda ni la causa. Con `node` directo no pasa. **Va antes de producción.**

## Criterio de aceptación

Tests con el proceso real, vistos en rojo antes.

- Se ve si la API puede arrancar con `node` directo. Si se puede, el `start` cambia y la nota dice qué se comprobó. Si no, la nota dice por qué, y se le pregunta a la sesión de revisión antes de seguir.
- Una segunda señal durante el apagado, y una señal mientras espera para escribir una falla, no pierden la causa.
- Usa la salida del log de `@crm/observabilidad` y borra la propia. Con el log sano, las líneas son las mismas.
- El test del log de T1-636 se queda en `apps/api` y sigue probando el proceso real: no se borra ni se afloja al mover el código.
- No toca el `package.json` de la raíz ni `infra/`, que son de control: si hiciera falta, lo dice la nota.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- `apps/api/package.json` (`start`) y `apps/api/src/servidor.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #644, 2026-12-30. Lo mismo en el worker es parte de [T1-635](T1-635-worker-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md).
- Ajustada el 2026-12-30 por [T2-109](T2-109-plan-seguimientos-de-las-pr-649-a-660.md): va antes de producción. Hasta que esté, ninguna otra tarea cambia sola `apps/api/src/salidaDelLog.ts`, que tiene una copia en `@crm/observabilidad`. Hoy la API no arranca con `node` directo: `plataforma/archivos/src/s3.ts` y `plataforma/observabilidad/src/observabilidad.ts` usan una sintaxis de TypeScript que Node no saca solo, y arreglarla es de esos paquetes (revisión de la PR #658).
- Ajustada el 2026-12-31 por [T2-112](T2-112-plan-seguimientos-de-las-pr-641-a-667.md): en producción la API corre con `node --import tsx src/servidor.ts`, sin pnpm ni shell delante y sin `--experimental-transform-types`, como el worker en [T1-635](T1-635-worker-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md). Reemplaza lo que la nota anterior dice de `node` directo: no hace falta cambiar esos paquetes. `tsx` va en `dependencies` de `apps/api`. El test usa ese mismo comando, con dos señales seguidas durante un cierre lento, y se ve en rojo antes (acordado con la sesión de revisión, 2026-12-31).

### Qué se hizo (2026-12-31)

- **El `start` es `node --import tsx src/servidor.ts`**, un solo proceso, como en el worker. El comando `tsx` corría la API como hija y la mataba si no le contestaba enseguida: salía con 143, sin la causa. `tsx` va en las `dependencies` de `apps/api`, con la versión de la raíz. En el lock cambia solo la entrada de `apps/api`. `dev` no cambió.
- **Usa la salida del log de `@crm/observabilidad`.** Se borraron `src/salidaDelLog.ts` y la `ultimaLinea` propia, como pide el criterio y detalla [T1-654](T1-654-observabilidad-la-salida-del-log-es-una-sola-para-la-api-y-el-worker.md): ya no hay dos copias. Los tests del log se quedan los dos: `src/logSinSalida.test.ts`, el del proceso real, cambió solo de dónde toma `PLAZO_DE_SALIDA_MS`, y `src/salidaDelLog.test.ts` prueba ahora la salida del paquete con el nombre «API».
- **`src/salidaDelLog.test.ts` repite el del paquete.** T1-654 decía de borrarlo, pero el pre-commit rechaza sacar asserts y no se le pidió una excepción. Sobra, no molesta: si la revisión quiere sacarlo, es otra tarea.
- **La segunda señal y un apagado que no termina prolijo pasan por `ultimaLinea`** (`src/apagado.ts`): esperan lo pendiente y, si el log no se puede escribir, la causa va a la salida de error.
- **La API atiende las señales desde antes de arrancar** (`src/servidor.ts`). Antes las tomaba recién al escuchar: una señal mientras esperaba para escribir la falla del arranque la cortaba, también con `node`, y se perdía todo.
- **La prioridad de la revisión final es alta**, y no media como dice la primera nota: `docs/automatizacion.md` la pide siempre que se toca `servidor.ts`, y `pr.mjs` lo controla.
- No se tocan los manejadores de `exit` ni los de las señales de otros.

### Qué cambia

| Caso, en el proceso real | Antes | Ahora |
| --- | --- | --- |
| Otra señal mientras espera a quien lee el log | Salía con 143 y perdía la causa | Espera, escribe todo y sale con 1 |
| Segunda señal, y quien lee el log se va | Salía con 1 y no decía por qué | Lo dice por la salida de error, con cuántas líneas se perdieron, y sale con 1 |
| El apagado vence y quien lee el log se va | Salía con 1 y no decía por qué | Lo mismo que la segunda señal |
| Señal durante un arranque que termina bien | Salía con 143, sin decir nada | Termina de arrancar, se cierra prolija y sale con 0 |
| Señal durante un arranque que falla | Igual | Dice por qué falló y sale con 1 |
| Señal durante un arranque que no termina | Igual | Lo espera hasta `API_APAGADO_MS`, lo dice (`ArranqueSinTerminar`) y sale con 1 |
| Con el log sano | Las líneas de siempre | Las mismas |

- **Una señal durante el arranque ya no es inmediata.** Es lo mismo que hace el worker, y acá con tope. Resuelve el límite que dejó [T1-636](T1-636-api-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md).
- **Queda un caso:** mientras Node carga el código, antes de la primera línea de `servidor.ts`, una señal todavía lo corta con 143. No hay nada pendiente de escribir.

### ¿Puede arrancar con `node` directo?

Sin `tsx`, no: es lo que dice la nota de arriba (`s3.ts` y `observabilidad.ts`). Se carga dentro del mismo proceso, sin `--experimental-transform-types`.

### Quién más la levanta

- `pnpm dev` (raíz) usa el `dev` del paquete, que sigue con `tsx watch`: es de desarrollo.
- Los tests que corren el proceso real ya usaban `node --import tsx`. Los de punta a punta de la web no levantan la API. No hay ninguna imagen de Docker, ni nada en `infra/`, `.github/` o `herramientas/`, que use el `start`: no hizo falta tocar archivos de control.
- `apps/api/README.md` dice ahora con qué comando se corre en producción y cuánto se espera.
- **Quedan dos textos viejos, fuera de esta tarea:** `docs/arquitectura.md`, sección Observabilidad, dice que la API «pasa a usarlas en T1-655», y el handoff, lo de abajo.

### Para la próxima PR de plan (el handoff)

En `plan/handoff-cierre.md`, fila «Cómo se corre la API en producción: su log», cambiar «El arranque con `tsx` se cambia en T1-655» por:

> Se levanta desde `apps/api` con `node --import tsx src/servidor.ts`, directo, sin `pnpm` ni un shell delante: con `pnpm start` no le llega el `SIGTERM`. El orquestador tiene que esperar 60 s antes de matarla, con los valores por omisión. Si se sube `API_APAGADO_MS`, dos veces ese valor más 40 s.

De dónde sale, con los 10 s de `API_APAGADO_MS`:

| Cierre | Como mucho |
| --- | --- |
| Primera señal, con la API atendiendo | 25 s: 10 de los pedidos en curso, 5 del modo degradado, 5 del cierre de la base y 5 del log |
| Primera señal, durante el arranque | 35 s: hasta 10 más, que es lo que espera a que termine de arrancar |
| Segunda señal, error sin atender o arranque que falla | 5 s del log, desde que se decide salir |

Docker da 10 s por omisión: no alcanzan.

### Verificación

- **En rojo antes, con el proceso real y el `start` del paquete:** 7 de los 9 tests nuevos de `src/senalesDelProceso.test.ts`. Los otros dos son los de dos señales con el log sano y con quien lee atrasado. Con el `start` anterior dependen de cuánto tarde la API en contestarle a `tsx`, y acá pasaron en cuatro corridas. Por eso hay uno con una señal más, que con `tsx` falla siempre (tres de tres): sale con 143 en lugar de 1.
- **Los topes de tiempo de esos tests se cuentan desde que la API recibe la señal,** no desde que se manda: con la máquina cargada, el del arranque fallaba sin que la API hiciera nada mal (lo encontraron dos lecturas independientes). Con el cambio, tres corridas del archivo a la vez pasaron las 27 pruebas con una carga de 73 en 4 núcleos.
- El cierre lento es un pedido a medio mandar, que la API espera. La base se atiende con `crm_app`.
- También pasan con la caché de `tsx` apagada (`TSX_DISABLE_CACHE=1`): la precarga que llena la salida mira que esté en el hilo principal.
- **Cada pieza, quitada de a una, hace fallar al menos un test:** el `start` nuevo (5), tomar las señales antes de arrancar (4), la salida para la última línea en el apagado (2) y el tope del arranque (1).
- **Ningún assert existente cambió ni se borró.**
- `pnpm --filter @crm/api start`, probado con pnpm 10.15: con un `SIGTERM` a pnpm, la API sigue como si nada.
- En verde, con Node 24: los 516 tests de `apps/api`, `pnpm lint`, los tipos de `apps/api`, `pnpm limites`, `pnpm trazabilidad` y `pnpm install --frozen-lockfile --offline`. `apps/worker` no usa nada de lo que cambió. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando a la API (el programa que atiende a la web) le piden dos veces seguidas que se cierre, o se lo piden mientras arranca o mientras espera para escribir una falla, ahora siempre queda dicho por qué se cerró. Antes el programa que la levantaba podía cortarla sin que quedara nada. Si no puede escribir en su log, lo dice por la otra salida, la de error. Cambió también el comando con el que se levanta en producción. Con el log sano, las líneas son las mismas.
- **Por qué es sensible:** toca cómo arranca y cómo se cierra la API, y su log puede tener el único respaldo de un cambio del modo degradado que no se pudo auditar. Además, la salida de error puede leerla gente que no tiene por qué ver datos de personas: de un error lleva solo un resumen, sin el mensaje ni el detalle (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿el servidor la levanta con `node --import tsx src/servidor.ts`, directo, sin `pnpm` ni un shell delante? Con `pnpm start` no le llega el aviso de que tiene que cerrarse. ¿Espera 60 segundos antes de matarla? Docker espera 10 si no se le dice otra cosa, y no alcanzan. ¿Alguien junta y revisa la salida de error, aparte del log?
- **Si está mal:** se corrige en `apps/api/src/servidor.ts`, `apagado.ts` y el `start` de `apps/api/package.json`, sin tocar la base ni ningún dato guardado. Las líneas del log que se hayan perdido no se recuperan.
