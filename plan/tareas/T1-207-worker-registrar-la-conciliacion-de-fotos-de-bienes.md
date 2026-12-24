---
id: T1-207
titulo: Worker: registrar la conciliación de las fotos pendientes de bienes con el almacén de archivos
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-206]
requisitos: []
requiere_humano: true
---

## Objetivo

Montar en el worker la tarea programada `bienes.conciliar-fotos` que exporta `@crm/bienes/worker` (T1-206). El worker hoy no tiene almacén de archivos: `Puertos` de `apps/worker/src/registro.ts` solo lleva `concesion` y `consultasDeRed`, y `apps/worker/package.json` no depende de `@crm/archivos`.

## Criterio de aceptación

- `apps/worker/package.json` suma `@crm/archivos`. `composicion.ts` arma un único almacén con `crearAlmacen(configuracionDesdeEntorno(entorno))` (como `apps/api/src/composicion.ts`) y `Puertos` suma `almacen: Almacen`, con un comentario que diga para qué lo usa (solo consultar; el worker no sube).
- En `modulos` de `src/registro.ts`, la entrada de bienes pasa a `tareas: ({ almacen }) => [...tareasDeBienes, crearTareaDeConciliarFotos({ almacen })]` (el nombre que defina T1-206).
- Las variables `ARCHIVOS_*` que exige `configuracionDesdeEntorno` (`plataforma/archivos/src/configuracion.ts`) son obligatorias para el worker como para la API; crearlas en `infra/`, `docker-compose.yml` y CI es de una persona (archivos de control).
- Tests en `apps/worker` (junto a los de composición o registro): la tarea `bienes.conciliar-fotos` queda registrada y recibe el almacén del punto de composición (un almacén de prueba, sin MinIO); sin la configuración de archivos el worker no arranca, con un mensaje que nombra la variable que falta.
- Al registrar `bienes.conciliar-fotos`, el `retryLimit` del trabajo queda fijado (por ejemplo, 0: la corrida siguiente, una hora después, es el reintento) y un test cubre el job que termina `failed`: desde la #402 (T1-300) la corrida lanza `ConciliacionConErrores` al final si alguna foto tuvo un error no transitorio, así que pg-boss lo marca fallido; el test comprueba que eso no frena las corridas siguientes ni reintenta en el acto.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #213 (T1-135), sesión del 2026-12-02.
- ADR 0009 §2 (puertos inyectados desde el punto de composición); ADR 0002.
- Revisión de la PR #402 (T1-300), sesión de revisión del 2026-12-21: criterio del `retryLimit` y del job `failed`.
- Verificado contra `origin/desarrollo` (`231e04c`): `apps/worker/src/registro.ts` (`Puertos`, entrada de bienes con `tareasDeBienes`), `apps/worker/src/composicion.ts` y `package.json`; `apps/api/src/composicion.ts` (`crearAlmacen(configuracion.archivos)`); `plataforma/archivos/src/configuracion.ts`.

## Notas

- Creada por T1-203 (2026-12-02). Humana porque depende de T1-206, que es humana (T0-30 inst. 9 y ADR 0012), y porque suma el almacén COMPLIANCE a un proceso más.
- Visto al verificar: la entrada de bienes de `registro.ts` usa solo `tareas` de `@crm/bienes/worker` (vacía) y no monta `crearTareasDeBienes` (el reloj del informe conjunto, REQ-BIE-003), que pide la fecha de firma del contrato y el worker no la tiene en su configuración (pendiente desde T1-44). No es de esta tarea: lo monta T1-208 (prioridad alta, primera de la próxima tanda humana; revisión de la PR #220). La que se integre segunda junta las dos listas en la entrada de bienes (`[...crearTareasDeBienes(...), crearTareaDeConciliarFotos({ almacen })]`).
- Ajustada por [T1-367](T1-367-plan-seguimientos-de-la-402.md) (2026-12-21): criterio del `retryLimit` y del job `failed`, pedido por la revisión de la #402.
- Hecha (2026-12-23, agente autónomo). Plan seguido: tests rojos primero (composición, configuración, proceso, `reintentos` y la tarea en el worker real), después el código.
  - `@crm/archivos` ya estaba en `apps/worker/package.json` (T1-126): no hubo que sumarlo.
  - `leerConfiguracionDeLosModulos` del worker lee las `ARCHIVOS_*` con `configuracionDesdeEntorno` y la misma regla que la API: `ARCHIVOS_S3_BUCKET` obligatoria en producción; fuera de producción, sin variables, el MinIO de `pnpm infra --profile archivos`. `composicion.ts` arma un solo `crearAlmacen` y lo pasa en `Puertos.almacen`; `componerModulos` acepta un `almacen` de prueba.
  - `TareaProgramada` suma `reintentos` (opcional), que va como `retryLimit` en cada envío, por cron o con `ejecutarAhora`. La conciliación va con 0; las demás tareas conservan los 2 de pg-boss. Con 0, una corrida que vence o que corta un apagado también queda `failed` y la retoma la hora siguiente.
  - `principal.ts` nombra una sola vez un problema del almacén que ven las dos configuraciones (módulos y exportación). Si falta `ARCHIVOS_S3_BUCKET` en producción salen dos renglones, uno por cada una, porque el texto es distinto.
  - Tests: `conciliarFotos.test.ts` (nuevo) corre el worker en modo producción como `crm_worker` con un almacén de prueba: la tarea consulta la clave de la foto pendiente y la cierra; con la escritura rota, la corrida del cron queda `failed` con `ConciliacionConErrores`, sin reintento, la siguiente corre y, arreglada la causa, concilia. Llevan `REQ-BIE-005` en el título, que ya estaba en `Estado: hecho`.
- **Tests existentes cambiados** (ninguno se afloja):
  - `composicion.test.ts`: `TAREAS_DE_LA_ETAPA_1` exigía exactamente catorce tareas y exige exactamente quince, las mismas más `bienes.conciliar-fotos`. El caso de la firma inválida arma su configuración a partir de la completa, porque ahora también lleva `archivos`; su assert no cambia.
  - `configuracionDeLosModulos.test.ts`: la lista exacta de obligatorias en producción pasa de cuatro a cinco, con `ARCHIVOS_S3_BUCKET` al final. El entorno `PRODUCCION` del archivo suma esa variable.
- **Queda para una persona (archivos de control):** pasarle al worker en el despliegue las mismas `ARCHIVOS_*` que a la API, con los mismos valores. La credencial necesita permiso para leer el objeto, su retención (`s3:GetObjectRetention`) y consultar el bucket.
- **Riesgo visto al leer el caso de uso:** si el worker apunta a otro bucket que existe, o tiene más `ARCHIVOS_RETENCION_DIAS` que la API, la conciliación marca `fallida` una foto que sí se subió, y ese estado es final. El archivo sigue retenido en su bucket. Nada compara las dos configuraciones al arrancar.
- **Sin probar:** la tarea dentro del worker contra un MinIO o S3 real; el caso de uso con MinIO y `crm_worker` lo cubre `modulos/bienes/src/credencialDelWorker.test.ts`. No se tocaron `infra/`, `docker-compose.yml`, CI ni `.env*`.
- **Revisión:** la sesión no tenía subagentes, así que no hubo revisores en contexto limpio. El mismo agente revisó el diff con los criterios de `revisor-codigo` y `revisor-seguridad`, sin hallazgos altos. Falta una revisión independiente.
- `pnpm verificar` en verde el 2026-12-23 con Node 22 (el repo pide 24).

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** el worker revisa cada hora las fotos de observaciones cuya subida quedó a medias: si el archivo está en el almacén, da la foto por guardada; si no está o no cumple los controles, la marca fallida. Para eso el worker usa el almacén de evidencias, que antes no usaba. En producción ya no arrancaba sin `ARCHIVOS_S3_BUCKET` por la exportación completa; ahora también lo exige por esta tarea.
  En `apps/worker/src/composicion.test.ts` la lista exacta de tareas pasó de catorce a quince; en `apps/worker/src/configuracionDeLosModulos.test.ts` la de variables obligatorias en producción pasó de cuatro a cinco.
- **Por qué es sensible:** las fotos respaldan las observaciones sobre el estado de los bienes, que solo se pueden hacer hasta cerrar el informe inicial (contrato 6.3.5), y una foto marcada fallida no vuelve a pendiente.
- **Qué mirar:** ¿el worker de producción tiene las mismas variables `ARCHIVOS_*` que la API, con el mismo bucket y los mismos días de retención? Las carga una persona en el despliegue y nada comprueba que coincidan.
- **Si está mal:** con otro bucket o más días de retención que la API, fotos que sí se subieron quedan fallidas y no figuran en la observación. El archivo no se borra, pero hay que corregir la variable y volver a cargar la foto antes de que cierre el informe inicial.
