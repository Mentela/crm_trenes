# Módulo de planificación y supervisión del tráfico

Paquete `@crm/trafico`, esquema `trafico`. Por ahora registra, por línea, la transición (firma del contrato y TdP), la decisión sobre el sistema de tráfico (mantener el STC de BCyL con licencias o un sistema alternativo), su comunicación a la AC con la constancia y su huella, y el reloj que avisa si la comunicación falta; y genera la matriz de cumplimiento del técnico 9.2 y 9.3. Después suma la planificación, la capacidad, la supervisión de la circulación y lo demás de [plan/requisitos/TRA.md](../../plan/requisitos/TRA.md). Fuentes: contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11; técnico 9.2 y 9.3.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos (`catalogos.ts`), datos de la decisión y de la comunicación (`decision.ts`), constancia (`constancia.ts`), reloj del día 120 y de la TdP (`reloj.ts`) y matriz del técnico 9.2 y 9.3 (`matriz.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`decisiones.ts`, `avisos.ts`) |
| `src/http/` | `crearPluginDeTrafico(dependencias)`: el plugin de Fastify que monta `apps/api` (T1-84), con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (T1-85) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |
| `src/matriz.ts` | `pnpm --filter @crm/trafico matriz`: imprime la matriz en Markdown, generada desde `plan/requisitos` |

## Montaje

`crearPluginDeTrafico({ db, almacen, reloj? })` recibe de la app:

- `db`: el Kysely de la base única.
- `almacen`: el almacén de `@crm/archivos` (S3 con bloqueo de objetos) donde quedan las constancias.
- `reloj` (opcional): de dónde sale «hoy»; por defecto, el del sistema.

Las fechas de la transición no son configuración de la app: se cargan por línea con la decisión, así el reloj del worker no necesita nada más que la base.

## Decisión y comunicación (REQ-TRA-002)

- **Decisión de la línea**: una por línea y empresa (`belgrano`, `san-martin` o `urquiza`). Lleva la firma del contrato y la TdP (posterior a la firma), y cuando se toma, la decisión (`mantener_bcyl` o `sistema_alternativo`) con su fecha (no anterior a la firma), el nombre del sistema (obligatorio para el alternativo, contrato 7.7.2) y el fundamento (licencias, certificaciones y adecuaciones; qué «certificaciones» pide el 7.7.2 no está definido y queda como texto, «Interpretación: validar con el asesor»). Las faltas salen todas juntas en un 422 `decision-invalida`.
- **Comunicación a la AC**: la nota (fecha, no anterior a la decisión ni posterior a hoy, y número de nota o expediente) con su constancia en PDF, JPEG o PNG de hasta 20 MB, que tiene que ser del tipo declarado. La constancia se sube al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo en modo compliance (REQ-PLA-008); el registro guarda clave, versión, huella, tamaño y lo que se comunicó (decisión y sistema). Se comunica la versión de la decisión que vio la persona: si cambió, 409.
- **Comunicación vigente**: la última comunicación (por fecha de la nota, y a igual fecha por orden de registro) informó la decisión y el sistema actuales; los hitos se cumplen con la primera de la racha final de comunicaciones que los informaron. Si la línea cambia de decisión o de sistema después de comunicar, o vuelve a una que ya había comunicado antes de otra, hace falta comunicar de nuevo (contrato 5.2.2 inc. 2).
- **Reloj** (`@crm/plazos`, hora argentina): desde la firma, el día 120 (PBCG 3.2.11) vence al final de ese día y la TdP, al final del día anterior. Cada respuesta trae el estado de los dos hitos (`en_curso`, `por_vencer` desde 30 días antes, `vencido` o `cumplido` con la comunicación vigente). La tarea `trafico.avisos-de-comunicacion` corre todos los días a las 6:23 y avisa 30 y 7 días antes de cada hito a las líneas sin comunicación vigente; cada aviso queda una sola vez en `trafico.avisos_de_comunicacion`.

## Matriz del técnico 9.2 y 9.3

`dominio/matriz.ts` lista cada inciso del técnico 9.2.1 (1 a 6), 9.2.2 a 9.2.6, 9.3.1 (1 a 3) y 9.3.2 con los requisitos cuya `Fuente` lo cita y su estado (`cubierto` si todos están hechos, `en-curso` si alguno avanzó, `pendiente` o `sin-requisitos`). Lee las citas que siguen a «técnico» hasta que cambia el documento o el segmento (`;`), sin lo que está entre paréntesis o comillas; un artículo citado sin inciso cubre todos sus incisos. Se genera cada vez desde `plan/requisitos/*.md` (TRA.md y los demás): no se guarda una copia.

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /trafico/decisiones-de-sistema` | leer `trafico.decision-de-sistema` | Listado filtrado por el alcance en SQL (`filtroDeAlcance`: empresa y línea; un usuario restringido a ramales no ve decisiones de la línea entera), por `linea`, paginado por id (`despuesDe`, `limite` hasta 200) |
| `POST /trafico/decisiones-de-sistema` | escribir `trafico.decision-de-sistema` | Alta; la empresa es la del usuario y la línea tiene que estar en su alcance; una segunda decisión de la misma línea, 409 |
| `GET /trafico/decisiones-de-sistema/:id` | leer `trafico.decision-de-sistema` | Detalle con comunicaciones y reloj; 404 si no existe o es de otro alcance |
| `PATCH /trafico/decisiones-de-sistema/:id` | escribir `trafico.decision-de-sistema` | Edición con `version` (409 si es vieja); la empresa no cambia y la línea nueva también pasa por `exigir`; una decisión ya comunicada a la AC no cambia de línea (409) |
| `POST /trafico/decisiones-de-sistema/:id/comunicaciones` | escribir `trafico.decision-de-sistema` | Comunicación a la AC con la constancia en base64; una nota con fecha anterior a la de la última comunicación de la decisión, 422 |

Separación de funciones (contrato 5.2.1 inc. 7 y 5.2.2 inc. 2): el alta, la edición y la comunicación a la AC exigen además, en el caso de uso, que el usuario sea el concesionario dueño de la decisión (`exigirConcesionario` en `aplicacion/comun.ts`, después de `exigir`): rol `concesionario`, sin `subcontratista` ni `operador` sumados, y de la misma empresa que la decisión. Un operador o un subcontratista que ve la decisión, aun en su propia empresa, un usuario que suma alguno de esos roles al de concesionario y un concesionario de otra empresa con la decisión en su alcance reciben 403; fuera de su alcance sigue siendo 404. En el alta, el alcance y el rol se controlan antes que el cuerpo (`preValidation` con `exigirPermisoDeAlta`): quien no puede registrar recibe 404 o 403, nunca un 400 o un 422.

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`trafico.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): los registros del sistema de tráfico se conservan todo el plazo (técnico 9.2.5). REQ-TRA-002 no pide una fecha de conservación propia, así que las tablas no llevan `conservar_hasta`.
- Cada tabla lleva `empresa_id` y, decisiones y avisos, `linea`, con índice (contrato 7.2.10.2); ninguna lleva ramal: la decisión es de la línea entera. La base rechaza el cambio de `empresa_id` de una decisión (`trafico.empresa_inmutable()`) y cualquier `UPDATE` de una comunicación o un aviso (`trafico.rechazar_cambio()`).
- `crm_app` tiene `select`, `insert` y `update` sobre decisiones, y `select` e `insert` sobre comunicaciones y avisos.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_TRAFICO`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento lleva datos personales ni el contenido de la constancia: va su huella. Las fechas van como `AAAA-MM-DD`.

### Campos comunes

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId` | string | Empresa dueña del registro (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | Línea (`belgrano`, `san-martin` o `urquiza`) |
| `decisionId` | string | Id de la decisión de la línea (`dst_…`) |

### `trafico.decision-del-sistema-registrada` · versión 1

Lo publica el alta de la transición de una línea (REQ-TRA-002). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `firmaDelContrato` | string | Desde acá corren los 120 días |
| `tomaDePosesion` | string | Desde acá rige el sistema comunicado |
| `decision` | `mantener_bcyl` \| `sistema_alternativo` \| null | `null` mientras la línea no decidió |
| `decididaEl` | string \| null | Fecha de la decisión |
| `sistema` | string \| null | Nombre del sistema; obligatorio para el alternativo |
| `fundamento` | string \| null | Licencias, certificaciones y adecuaciones |
| `comunicacionVigente` | boolean | La AC conoce la decisión y el sistema actuales |

Reservados: ninguno.

### `trafico.decision-del-sistema-actualizada` · versión 1

Lo publica cada edición de la decisión. Datos: los mismos de `trafico.decision-del-sistema-registrada`, ya con el cambio, más `cambios` (string[]: los campos que cambiaron) y `version` (number: la versión de la decisión después del cambio).

Reservados: ninguno.

### `trafico.sistema-comunicado-a-la-ac` · versión 1

Lo publica cada comunicación a la AC (REQ-TRA-002; contrato 5.2.2 inc. 2). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `comunicacionId` | string | Id de la comunicación (`cst_…`) |
| `decision` | `mantener_bcyl` \| `sistema_alternativo` | Lo que se comunicó |
| `sistema` | string \| null | El sistema que se comunicó |
| `comunicadaEl` | string | Fecha de la nota |
| `referencia` | string | Número de la nota o del expediente |
| `huella` | string | SHA-256 de la constancia (REQ-PLA-008) |

Reservados: ninguno.

### `trafico.comunicacion-del-sistema-pendiente` · versión 1

Lo publica la tarea `trafico.avisos-de-comunicacion` cuando una línea sin comunicación vigente llega a 30 o 7 días de un hito (REQ-TRA-002). Lo usan las notificaciones. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `avisoId` | string | Id del aviso (`avt_…`) |
| `hito` | `dia-120` \| `toma-de-posesion` | Qué vence |
| `umbralDias` | number | 30 o 7 |
| `venceEl` | string | Último día para comunicar por este hito |
| `restanteDias` | number | Días civiles que faltan al emitir el aviso |

Reservados: ninguno.
