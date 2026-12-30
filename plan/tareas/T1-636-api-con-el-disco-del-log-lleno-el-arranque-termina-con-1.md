---
id: T1-636
titulo: API: con el disco del log lleno, el arranque y un error sin atender avisan y terminan con código 1
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-581]
requisitos: []
requiere_humano: false
---

## Objetivo

La API usa el log por omisión también para sus últimas líneas. Si no se puede escribir, el error se pierde y el proceso puede quedar vivo sin atender. El worker ya lo resolvió para un error sin atender ([T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md)).

## Criterio de aceptación

- El error del arranque (`apps/api/src/servidor.ts:50`) y el de un error sin atender (`apps/api/src/fallasDelProceso.ts:20`) se escriben con la salida enseguida. Si la salida estándar falla, van a la de error, con el resumen y sin el mensaje ni el `detail`.
- El proceso termina siempre con código 1. Tests con la salida a `/dev/full` y con la salida cerrada, para los dos casos.
- Con el disco sano, las líneas son las mismas que hoy (test).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- `plan/handoff-cierre.md`, sección e, fila de la PR #621
- `apps/worker/src/log.ts:12` y `apps/worker/src/fallasDelProceso.ts`: el modelo

## Notas

- Prioridad baja. Pedida por la sesión de revisión en la PR #621, 2026-12-30. La misma falla en el arranque del worker es T1-635.
- Es lectura del código: `crearLog("fatal")` (`servidor.ts:11`) no recibe otra salida y `fallasDelProceso.ts` no tiene respaldo. Lo primero es verlo fallar en un test.

### Qué se hizo (2026-12-30)

- **La API escribe el log con su propia salida** (`crearSalidaDelLog`, `src/salidaDelLog.ts`), y no con la de pino. Escribe cada línea en el acto. Si quien lee está atrasado, guarda lo que no entró y lo reintenta cada 1 ms; con una tubería propia, la API sigue atendiendo mientras tanto (ver «Condición del despliegue»). Las líneas las sigue armando pino y son las mismas.
- **Por qué no alcanzaba con la de pino:** escribe en otro hilo, y al salir no sabe cuánto entró de lo último que mandó. Eso se pierde o queda cortado, y lo demás lo reintenta sin fin, también con el disco lleno.
- **Al salir se distingue el error:**
  - Definitivo (`ENOSPC`, `EPIPE` u otro): la última línea va enseguida a la salida de error, con `falloDelLog`.
  - Pasajero (`EAGAIN`, quien lee está atrasado): se esperan hasta 5 s (`PLAZO_DE_SALIDA_MS`) para escribir en orden lo pendiente y después la última línea. El proceso duerme entre intentos: no usa la CPU ni sigue atendiendo pedidos. Si el plazo vence, la última línea va a la salida de error.
- **Si se descartan líneas, la salida de error dice cuántas**, y nada de lo que decían.
- **Si quien lee el log se va mientras la API corre** (`EPIPE`), la API sigue, y lo dice en ese momento, una sola vez, por la salida de error, sin citar ninguna línea. Desde ahí se pierde el respaldo del modo degradado, y antes se sabía recién al cerrar.
- **Lo pendiente es una lista de líneas**, que se escribe de a lotes de unos 64 KB y se cuenta sin juntarla. Con todo en un solo texto, pasados unos 512 MB lanzaba «Invalid string length», también `cerrar()`.
- **De dónde salen los 5 s:** es lo que ya esperan el cierre del modo degradado y el del pool (`TOPE_DE_CIERRE_MS`), y la mitad de los 10 s que Docker da por omisión antes de matar el proceso. `docker-compose.yml` no define otro valor.
- `ultimaLinea` (`src/fallasDelProceso.ts`) la usan los dos casos: el error sin atender y el del arranque (`src/servidor.ts`), que respeta `LOG_LEVEL` como antes.
- **Vale para cualquier salida de la API**, también el apagado prolijo: usa la misma salida y el mismo plazo.
- **El `motivo` del arranque también va a la salida de error.** Lo llevan solo los errores que escribe la propia API para quien despliega (`fallaDelArranque`, T1-581), que no citan a la base. De cualquier otro, solo el resumen.

### Qué pasaba, visto en el proceso real

| Caso | Antes | Ahora |
| --- | --- | --- |
| Arranque o error sin atender, con `/dev/full` o sin nadie que lea | Salía con 1 y no decía nada | El resumen en la salida de error, y sale con 1 |
| Disco lleno, con líneas anteriores sin escribir | **No terminaba nunca**: el test lo cortó a los 90 s, en los dos casos | Sale con 1 y dice por qué |
| Quien lee el log se atrasa menos de 5 s, con 3000 líneas pendientes | Se perdían líneas o la última quedaba en el medio | Llegan todas, enteras y en orden, y al final la del error |
| Quien lee el log no vuelve, con líneas pendientes | **No terminaba nunca** | Sale con 1 a los 5 s y dice cuántas líneas descartó |

La primera versión de esta PR trataba el atraso como un error definitivo y descartaba lo pendiente sin avisar. Lo encontró la revisión: con 3000 líneas y un lector que empieza a los 20 s llegaban 2943 en `desarrollo` y 799 en la rama.

La segunda versión esperaba 20 ms cada vez que la tubería (64 KB) se llenaba, aunque quien lee estuviera al día: en 5 s salían entre 16 y 30 MB. Lo encontró la revisión: con 60.000 líneas pendientes y un `cat` leyendo descartó 21.181 en una corrida y 7889 en otra, y con `desarrollo` llegaban todas. Con 1 ms llegaron las 60.000 en cinco corridas seguidas, en menos de 200 ms.

### Condición del despliegue

- **La API tiene que correr sin terminal y con una tubería propia para la salida estándar.** En una terminal, o si la tubería la comparte otro proceso de Node que termina y la deja bloqueante, cada escritura espera a que lean. Con el lector parado, la API no atiende nada, ni `SIGTERM`, y el plazo de 5 s no corre.
- **La salida de error va por otra tubería,** no por la misma del log (sin `2>&1`). Si es la misma y quien lee sigue atrasado al vencer los 5 s, se pierden también la última línea y la cuenta de lo descartado: la API sale con 1 sin decir por qué. Se comprobó con el proceso real.
- **`pnpm start` usa `tsx`**, que corre la API como hija de otro proceso de Node con la misma salida. No se arregla acá: va en otra tarea.

### Límites

- **El apagado prolijo sale con 0 aunque descarte líneas.** Lo avisa por la salida de error, con cuántas fueron. Quien mire solo el código de salida no se entera.
- **Una señal durante el arranque pierde lo pendiente sin aviso.** Hasta que la API atiende, `SIGTERM` y `SIGINT` no tienen quien los tome (`instalarApagado` va al final), y Node termina sin pasar por la salida del log.
- **Con quien lee parado, lo pendiente se guarda en memoria sin tope.** Aceptado por la revisión: va al handoff. Mientras tanto, reintentar cada 1 ms usa cerca del 5 % de un núcleo (270 ms de CPU en 5 s).
- **El plazo de 5 s** lo aceptó la revisión. Si quien lee se atrasa más que eso justo cuando la API sale, se pierden las líneas que no entraron, y puede quedar una cortada. Entre ellas puede estar el respaldo de un cambio del modo degradado sin auditar (ADR 0019 §3). Antes se esperaba sin fin. La salida de error dice cuántas fueron.
- **Los 5 s se suman a lo que tarde el apagado.** Si los pedidos en curso ya usaron los 10 s de `API_APAGADO_MS` y además el log está trabado, Docker puede matar el proceso antes. Ya pasaba: la espera de antes no tenía fin.
- **Si una línea anterior ya no se pudo escribir**, puede llegar primero ese aviso (`ENOSPC`) como error sin atender, y el del arranque no queda. Se sabe igual por qué se cerró. Es lo mismo que hace el worker.
- **Si el log va a un archivo**, cada línea se escribe sin pasar a otro hilo. Medido con 100.000 líneas, a un archivo y a otro proceso: tarda cerca de la mitad que con la de pino.
- **El worker tiene el mismo patrón** en `apps/worker/src/fallasDelProceso.ts:21`: ante cualquier error de escritura, también `EAGAIN`, saca los avisos de salida y descarta lo pendiente. No se tocó: va en otra tarea.
- **Tarea que se propone, de `plataforma/observabilidad`, prioridad baja, después de T1-635:** llevar ahí `crearSalidaDelLog` y `ultimaLinea`, y usarlas en el worker.

### Verificación

- **En rojo antes:** en la primera versión, 7 de los 12 tests de `src/logSinSalida.test.ts`, que corren el proceso real. En la segunda, 6 de los 7 nuevos: el lector que se atrasa y vuelve, el que no vuelve nunca y el que se va mientras se lo espera, cada uno en el arranque y en un error sin atender. El séptimo (una salida con código 0 no pierde líneas) pasaba de entrada: fija que no se rompa.
- **En la tercera versión, en rojo antes en el proceso real:** 60.000 líneas pendientes con quien lee al día (descartó 7562), y el aviso de `EPIPE` en marcha. Tests nuevos de lo que pasa mientras corre: en el proceso real (`src/logSinSalida.test.ts`) y con una salida simulada (`src/salidaDelLog.test.ts`).
- **Cada regla tiene un test que falla sin ella.** Se quitó de a una, y falló al menos un test: reintentar en marcha, cerrarse con el disco lleno, seguir con `EPIPE`, avisarlo, contar lo que llega después de la rotura, un solo plazo en total, la espera de 1 ms, escribir de a lotes, contar sin juntar, no reintentar de más y no contar la última línea.
- El test de más de 512 MB repite 600 veces la misma línea de 1 MB: en memoria está una sola vez.
- No necesitan la base. Cada proceso tiene 90 s para terminar y se mata aunque el test falle.
- **Un assert de esta misma PR ahora exige más:** el del arranque con el log sano pedía las cuatro líneas sin mirar el orden, y ahora las pide en orden. Ningún otro cambió, ni se tocó ninguno anterior a la PR.
- En verde, con Node 24: `pnpm lint`, el control de tipos de `apps/api`, `pnpm limites`, `pnpm trazabilidad` y los tests de `apps/api`. La última corrida entera de `apps/api`, con `desarrollo` unido: 442 de 442. `apps/worker` no usa nada de lo que cambió. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando la API no puede arrancar, o se cierra por un error que nadie atendió, y no puede escribir en su log, ahora lo dice por la otra salida, la de error, y siempre termina. Si el problema es que quien lee el log está atrasado, primero lo espera hasta 5 segundos para no perder líneas; si no vuelve, avisa cuántas se descartaron. Si quien lee el log se va mientras la API atiende, sigue y lo avisa en ese momento. Antes no decía nada y podía quedar trabada sin atender. Con el log sano, las líneas son las mismas.
- **Por qué es sensible:** toca el arranque de la API y cómo escribe todo su log, donde puede estar el único respaldo de un cambio del modo degradado que no se pudo auditar. Además, lo que sale por la salida de error puede leerlo gente que no tiene por qué ver datos de personas, así que lleva solo el resumen, sin el mensaje ni el detalle de la base (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿alguien junta y revisa también la salida de error de la API, y no solo el log? Si no, el aviso existe pero nadie lo ve. ¿Alcanzan 5 segundos de espera antes de descartar líneas? ¿La API se despliega sin terminal y con una salida que no comparte con otro programa? Si no, un lector parado la deja sin atender, y tampoco se apaga cuando se lo piden. ¿La salida de error se junta aparte del log? Si las dos van juntas y nadie lee, no queda ni el motivo del cierre. ¿Se acepta que el apagado normal termine como correcto (código 0) aunque descarte líneas, con el aviso en la salida de error? ¿Y que, si la detienen mientras arranca, lo que faltaba escribir se pierda sin aviso?
- **Si está mal:** se corrige en `apps/api/src/salidaDelLog.ts`, `fallasDelProceso.ts` y `servidor.ts`, sin tocar la base ni ningún dato guardado. Las líneas que se hayan descartado no se recuperan.
