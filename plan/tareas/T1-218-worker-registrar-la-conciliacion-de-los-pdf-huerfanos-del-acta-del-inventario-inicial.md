---
id: T1-218
titulo: Worker: registrar la conciliación de los PDF huérfanos del acta del inventario inicial de bienes
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-207, T1-217]
requisitos: []
requiere_humano: true
---

## Objetivo

Montar en el worker la tarea programada que exporta `@crm/bienes/worker` para conciliar los PDF huérfanos del acta del inventario inicial (T1-217). Seguimiento bajo de la revisión de la PR #223 (T1-167), sesión del 2026-12-02. El almacén del worker lo suma T1-207 (`Puertos` con `almacen`, `@crm/archivos` en `package.json`).

## Criterio de aceptación

- En la entrada de bienes de `src/registro.ts`, la lista de tareas suma la de T1-217 con el almacén del punto de composición (por ejemplo `crearTareaDeConciliarPdfsDelActa({ almacen })`, el nombre que defina T1-217), junto a las que ya monten T1-207 y T1-208.
- Tests en `apps/worker`: la tarea queda registrada y recibe el almacén del punto de composición (un almacén de prueba, sin MinIO).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #223 (T1-167), sesión del 2026-12-02.
- ADR 0009 §2 (puertos inyectados desde el punto de composición); ADR 0002.
- Verificado contra `origin/desarrollo`: `apps/worker/src/registro.ts` (`Puertos`, entrada de bienes), `plan/tareas/T1-207-worker-registrar-la-conciliacion-de-fotos-de-bienes.md` y `T1-208-worker-prioridad-alta-montar-el-reloj-del-informe-conjunto-de-bienes.md`.

## Notas

- Creada por T1-209 (2026-12-02). Humana porque depende de T1-217 y T1-207, que son humanas (T0-30 inst. 9 y ADR 0012).
- Hecha (2026-12-24, agente autónomo). Plan seguido: tests rojos primero (registro, arranque y la tarea en el worker real), después el código.
  - `src/registro.ts`: la entrada de bienes suma `crearTareaDeConciliarPdfsDelActa({ almacen })` con el almacén del punto de composición que ya armaba T1-207. Va con `reintentos: 0`, que la tarea no pedía: cada corrida suma las lecturas vencidas de un PDF y alerta a la tercera, y un reintento en el acto las contaría dentro de la misma hora. No hay variables nuevas ni cambios de esquema.
  - `src/conciliarPdfsDelActa.test.ts` (nuevo) corre el worker en modo producción como `crm_worker` con un almacén de prueba: una intención pasa a `huerfana`, otra a `fallida` y otra a `huella-distinta`, cada una auditada, y la alerta de la última sale en el log del worker con nivel `error`. Con la escritura rota, la corrida queda `failed` sin reintento, la intención sigue `pendiente` y, arreglada la causa, la corrida siguiente la concilia.
- **Tests existentes cambiados** (ninguno se afloja):
  - `composicion.test.ts`: `TAREAS_DE_LA_ETAPA_1` exigía exactamente quince tareas y exige exactamente dieciséis, las mismas más `bienes.conciliar-pdfs-del-acta`.
  - `conciliarFotos.test.ts`: el almacén de prueba suma `versionesDe`, porque la tarea nueva la exige al armarse; ningún assert cambia. La PR #420, abierta, toca un test de `apps/worker`: si es este, puede haber conflicto.
- **Qué pasa si el almacén del worker está mal configurado** (leído en `modulos/bienes`, sin tocarlo; hace falta otra tarea de ese módulo, como T1-393 para las fotos). La conciliación sí puede marcar por error. No borra ni cambia ningún archivo, acta ni comunicación, y la verificación del inventario no lee estas marcas; pero cada marca queda en la auditoría encadenada y no se puede sacar.
  1. **Otro bucket que existe, o vacío:** `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts:281` y `:473-477` marcan `fallida` (`archivo-ausente`) toda intención pendiente de más de una hora, hasta 500 por corrida, sin alerta ni comprobación previa del almacén. Corregido el bucket, la corrida siguiente la vuelve a mirar y la corrige solo si la intención se registró hace menos de 30 días (`TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS`, `:78`, usado en `:369`). Pasado ese plazo la marca es final, también para una que se concilia por primera vez con más de 30 días. Comprobado con un test temporal que no quedó en el repo: con el almacén vacío, una intención de 2 horas y otra de 31 días pasaron a `fallida` sin alertas; con el almacén corregido, la primera pasó a `huerfana` y la segunda siguió `fallida`.
  2. **Bucket que no existe:** no marca nada. `consultar` da «no está», pero `versionesDe` falla con `NoSuchBucket` y la intención queda `pendiente` con un `warn` (leído en el código, sin test acá). Lo mismo vale para una credencial rechazada.
  3. **`ARCHIVOS_TAMANO_MAXIMO_MB` mayor que 50 en la API:** `modulos/bienes/src/worker.ts`, `crearTareaDeConciliarPdfsDelActa` no recibe ni pasa `tamanoMaximoDeArchivo`, así que `conciliacionDePdfsDelActa.ts:401` y `:260` usan 50 MiB. Un PDF legítimo más grande cuya carga se cortó queda `huella-distinta`, que es final, con una alerta falsa de manipulación. Pasa aun con el bucket correcto. **Hasta que bienes reciba el tope, el worker no arranca si `ARCHIVOS_TAMANO_MAXIMO_MB` no es 50** (`src/configuracionDeLosModulos.ts`, con su test).
  4. **`fallida` sin mirar si un documento nombra el archivo:** la rama `ausente` (`:473-477`) no llama a `documentoQueLaNombra`. Hoy no se alcanza: el acta o la comunicación y la marca `asentada` se confirman en la misma transacción (`actaDelInventario.ts:305-308` y `:408-417`).
- **Otro límite del caso de uso:** `conciliacionDePdfsDelActa.ts:591-599` no aísla el error de base de una intención. Si una falla siempre al escribirse, corta la corrida cada hora y las más nuevas no se concilian; el trabajo queda `failed`.
- **Queda para una persona (archivos de control):** las mismas `ARCHIVOS_*` que la API, como pidió T1-207. Para esta tarea la credencial del worker necesita, además de leer el objeto y su retención, listar las versiones del bucket (`s3:ListBucketVersions`) y leer una versión (`s3:GetObjectVersion`).
- **Sin probar:** la tarea dentro del worker contra un MinIO o S3 real; el caso de uso con MinIO y `crm_worker` lo cubre `modulos/bienes/src/credencialDelWorker.test.ts`.
- **Revisión:** la sesión no tenía subagentes, así que no hubo revisores en contexto limpio. El mismo agente revisó el diff con los criterios de `revisor-codigo` y `revisor-seguridad`, sin hallazgos altos en `apps/worker`. Falta una revisión independiente.
- Los pasos de `pnpm verificar`, corridos por separado, en verde el 2026-12-24 con Node 22 (el repo pide 24): 502 archivos y 6004 tests.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** el worker revisa cada hora los PDF del acta del inventario inicial y de sus comunicaciones cuya carga quedó a medias, y anota si el archivo está sin usar, si no llegó o si no es el que se registró. Antes esa revisión existía pero nadie la corría.
  En `apps/worker/src/composicion.test.ts` la lista exacta de tareas pasó de quince a dieciséis.
- **Por qué es sensible:** cada marca queda en la auditoría encadenada, sobre documentos del acta de toma de posesión (contrato 5.4.2), y no se puede borrar. No cambia el acta ni borra archivos.
- **Qué mirar:** ¿el worker de producción usa el mismo bucket que la API, y el tamaño máximo de archivo (`ARCHIVOS_TAMANO_MAXIMO_MB`) es de 50 MB en los dos? El worker no arranca si su tamaño máximo no es 50; que la API use el mismo valor y el mismo bucket no lo comprueba nada.
- **Si está mal:** con otro bucket, un PDF que sí llegó queda anotado como que no llegó, sin alerta; se corrige solo si se arregla dentro de los 30 días de registrada la carga. Con un tamaño máximo mayor solo en la API, un PDF legítimo de más de 50 MB cuya carga se cortó queda anotado para siempre como distinto del registrado, con una alerta falsa de manipulación.
