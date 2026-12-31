---
id: T1-654
titulo: Observabilidad: la salida del log es una sola para la API y el worker
etapa: 1
modulo: plataforma/observabilidad
estado: hecha
depende: [T1-636]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-636](T1-636-api-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md) arregló en la API cómo se escribe el log cuando quien lo lee está atrasado, murió o el disco está lleno. El worker tiene la misma falla (`apps/worker/src/fallasDelProceso.ts:21`). La salida pasa al paquete común, así hay un solo código. **Va antes de producción.**

## Criterio de aceptación

- `@crm/observabilidad` exporta la salida del log y la última línea de un proceso que termina, con todo lo que quedó en T1-636: no se pierden líneas con un lector al día, no junta lo pendiente en un solo texto, avisa una vez si el lector muere, un solo plazo en total y la cuenta de lo descartado.
- Los tests de esas reglas vienen con ella. No cambia nada en `apps/`: la API sigue con la suya hasta que otra tarea la cambie por esta.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; `apps/api/src/salidaDelLog.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Después la usa [T1-635](T1-635-worker-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md) en el worker, y [T1-655](T1-655-api-una-segunda-senal-no-corta-el-apagado-sin-dejar-la-causa.md) en la API.
- Decidida por la sesión de revisión en la PR #644, 2026-12-30.

### Qué se hizo (2026-12-30)

- **`crearSalidaDelLog(proceso, escribir?)`** (`plataforma/observabilidad/src/salidaDelLog.ts`) es la de `apps/api/src/salidaDelLog.ts`, con el mismo código y sus comentarios. Cambian dos cosas: recibe el nombre del proceso («API», «Worker») para el aviso de que ya nadie lee el log, y declara la forma del destino en lugar de tomarla de pino.
- **`ultimaLinea(proceso, escribir, queda, texto)`** (`src/ultimaLinea.ts`) es la de `apps/api/src/fallasDelProceso.ts`, también con el nombre.
- **Las dos salen por el índice del paquete**, como todo lo demás, junto con `PLAZO_DE_SALIDA_MS` y el tipo `SalidaDelLog`.
- **Una dependencia interna nueva: `@crm/nucleo`.** `ultimaLinea` resume ella misma el error del log con `resumenDelError`, así ningún proceso puede pasarle el mensaje por descuido (Ley 25.326, arts. 4 y 9). El núcleo no depende de nada. No hay dependencias externas nuevas.
- **No se tocó `apps/`.** Hasta T1-655 y T1-635 hay dos copias del código: si se corrige una regla en una, hay que corregirla en la otra.

### Qué tiene que hacer cada proceso para usarla

Las dos agregan `@crm/observabilidad` a su `package.json`: hoy ninguna lo tiene.

**La API ([T1-655](T1-655-api-una-segunda-senal-no-corta-el-apagado-sin-dejar-la-causa.md)):**

- En `servidor.ts`, `crearSalidaDelLog("API")` y `ultimaLinea("API", …)`, las dos desde `@crm/observabilidad`. El `exit` que llama a `cerrar` y avisa cuántas se descartaron queda igual.
- En `fallasDelProceso.ts`, borrar `ultimaLinea` y usar la común. `instalarFallasDelProceso` se queda.
- Borrar `src/salidaDelLog.ts` y `src/salidaDelLog.test.ts`, que ya está en el paquete con los mismos asserts. `src/logSinSalida.test.ts` se queda, y toma `PLAZO_DE_SALIDA_MS` del paquete.
- Los textos no cambian: el nombre «API» da los mismos.

**El worker ([T1-635](T1-635-worker-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md)):**

- En `principal.ts`, antes que nada, `crearSalidaDelLog("Worker")` y el mismo `process.on("exit", …)` que la API: `cerrar()` y, si devuelve más de 0, el aviso con la cuenta.
- El log de `principal.ts:43` recibe esa salida. El de un error sin atender y el del arranque reciben `salida.alSalir`, y sus líneas pasan por `ultimaLinea("Worker", …)`.
- En `fallasDelProceso.ts`, **sacar `proceso.removeAllListeners("exit")`**: con la salida nueva borraría el `cerrar()` y se perdería lo pendiente. La espera sin fin que evitaba era de la salida de pino.
- Borrar `salidaEnElActo` (`log.ts`), si ya no la usa nadie. `porLaConsola` se queda: la usan las líneas que se escriben mientras el worker corre (`escribir`, en `fallas.ts`). Con la salida nueva, `write` ya no lanza: un disco lleno llega como error sin atender y cierra el worker, igual que la API. T1-635 tiene que decirlo en su nota.

### Para tener en cuenta

- **Importar el índice carga OpenTelemetry:** unos 0,2 s más al arrancar, contra 3 ms de la salida sola. Si molesta, se agrega una entrada propia al paquete, como `./pruebas`.
- **Node directo, sin `tsx`, no puede cargar el índice** (`observabilidad.ts:70` usa una sintaxis que Node no saca solo). La API tiene hoy el mismo problema en otros paquetes, por ejemplo `plataforma/archivos/src/s3.ts:113`: es lo primero que va a encontrar T1-655. Los dos archivos nuevos sí cargan con Node directo.
- La condición del despliegue y los límites son los de [T1-636](T1-636-api-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md): sin terminal, con una tubería propia, y la salida de error por otra.

### Verificación

- **Tests:** los 12 de la salida simulada, con los mismos asserts (cambia solo el nombre del proceso en el aviso); 11 con un proceso real, que corre un programa chico propio; y 2 de `ultimaLinea`. Los tres archivos tardan unos 6 s: los procesos corren a la par y 5 s son el plazo del lector que no vuelve.
- **De `logSinSalida.test.ts` de la API no vinieron** los que dependen de ella: el arranque como caso aparte, `LOG_LEVEL` y las líneas exactas de su log. Siguen en `apps/api`.
- **Cada regla tiene un test que falla sin ella.** Como el código se copió ya hecho, en lugar de verlos en rojo antes se quitó cada regla de a una (18 cambios), y siempre falló al menos un test:

| Se quitó | Fallan |
| --- | --- |
| La espera de 1 ms (20 ms) | 2 |
| Escribir de a lotes | 1 |
| Contar sin juntar la lista en un texto | 1 |
| Avisar el `EPIPE`; avisarlo una sola vez; seguir después | 3; 5; 4 |
| Un solo plazo en total | 2 |
| Contar lo que llega tras la rotura; lo pendiente al cerrar | 4; 3 |
| No contar la última línea | 3 |
| Cerrarse con el disco lleno; no tomarlo por un atraso | 2; 2 |
| Esperar al lector atrasado | 12 |
| Reintentar en marcha; no reintentar de más | 4; 2 |
| Escribir lo pendiente antes que la última línea | 5 |
| Mandar la última línea a la salida de error; con el resumen y no el mensaje | 6; 5 |

- En verde, con Node 24: `pnpm lint`, los tipos del paquete, `pnpm limites`, `pnpm trazabilidad` y los 55 tests de `plataforma/observabilidad`, con la cobertura por encima del mínimo. `apps/api` y `apps/worker` no usan todavía el paquete. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** la forma de escribir el log que ya tiene la API (espera a quien lo lee atrasado, avisa si nadie lo lee y dice cuántas líneas se perdieron) está ahora también en un lugar común, para que la usen la API y el worker. Todavía no la usa ninguno: el funcionamiento de hoy no cambia.
- **Por qué es sensible:** cuando el log no se puede escribir, la causa del cierre sale por la salida de error, que puede leer gente que no tiene por qué ver datos de personas. Lleva solo un resumen, sin el mensaje ni el detalle del error (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿se hicieron las dos tareas que siguen, T1-655 (API) y T1-635 (worker), y se borró la copia de la API? Hasta entonces hay dos copias de lo mismo, y el worker puede perder líneas del log al cerrarse.
- **Si está mal:** se corrige en `plataforma/observabilidad/src/salidaDelLog.ts` y `ultimaLinea.ts`, sin tocar la base ni ningún dato guardado.
