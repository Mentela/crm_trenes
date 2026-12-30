# Módulo de planificación y supervisión del tráfico

Paquete `@crm/trafico`, esquema `trafico`. Por ahora registra, por línea, la transición (firma del contrato y TdP), la decisión sobre el sistema de tráfico (mantener el STC de BCyL con licencias o un sistema alternativo), su comunicación a la AC con la constancia y su huella, y el reloj que avisa si la comunicación falta; fija la hora de la toma de posesión de cada línea; y genera la matriz de cumplimiento del técnico 9.2 y 9.3. Después suma la planificación, la capacidad, la supervisión de la circulación y lo demás de [plan/requisitos/TRA.md](../../plan/requisitos/TRA.md). Fuentes: contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11; técnico 9.2 y 9.3.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos (`catalogos.ts`), datos de la decisión y de la comunicación (`decision.ts`), constancia (`constancia.ts`), hora de la toma de posesión (`tomaDePosesion.ts`), reloj del día 120 y de la TdP (`reloj.ts`) y matriz del técnico 9.2 y 9.3 (`matriz.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`decisiones.ts`, `avisos.ts`, `tomaDePosesion.ts`) |
| `src/http/` | `crearPluginDeTrafico(dependencias)`: el plugin de Fastify que monta `apps/api` (T1-84), con sus esquemas (`esquemas.ts` y `esquemasDeLaToma.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `crearTareasDeTrafico`: `apps/worker` registra los suscriptores y las tareas que arma la función (T1-85, T1-389) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |
| `src/matriz.ts` | `pnpm --filter @crm/trafico matriz`: imprime la matriz en Markdown, generada desde `plan/requisitos` |

## Montaje

`crearPluginDeTrafico({ db, almacen, reloj? })` recibe de la app:

- `db`: el Kysely de la base única.
- `almacen`: el almacén de `@crm/archivos` (S3 con bloqueo de objetos) donde quedan las constancias.
- `reloj` (opcional): de dónde sale «hoy»; por defecto, el del sistema.
- `tomaDePosesion` (opcional; T2-87): `{ actaDeLaRed, concesion: { empresa, tomaDePosesion } }`, con `leerActaConfirmada` de `@crm/red-ferroviaria/consultas`, la empresa concesionaria y el instante de `CONCESION_TOMA_DE_POSESION`. Sin él, las rutas de la toma de posesión no se montan y sus casos de uso responden 503. Lo conectan la API (T2-89) y los datos de prueba (T2-90).

En el worker, `crearTareasDeTrafico({ firmaDelContrato, tomaDePosesion, empresa, lineas, reloj?, calendario? })` (`@crm/trafico/worker`) arma las tareas con los datos de la concesión: las dos fechas son civiles (`AAAA-MM-DD`), la TdP posterior a la firma, y las líneas, del catálogo; con datos que no sirven, falla al armarlas. `apps/worker` registra lo que arma esta función, con los datos de su configuración (T1-389).

La transición también se carga por línea con la decisión. Esas fechas son las que muestran las rutas de la decisión (`hitos`); los avisos usan las de la concesión.

## Decisión y comunicación (REQ-TRA-002)

- **Decisión de la línea**: una por línea y empresa (`belgrano`, `san-martin` o `urquiza`). Lleva la firma del contrato y la TdP (posterior a la firma), y cuando se toma, la decisión (`mantener_bcyl` o `sistema_alternativo`) con su fecha (no anterior a la firma), el nombre del sistema (obligatorio para el alternativo, contrato 7.7.2) y el fundamento (licencias, certificaciones y adecuaciones; qué «certificaciones» pide el 7.7.2 no está definido y queda como texto, «Interpretación: validar con el asesor»). Las faltas salen todas juntas en un 422 `decision-invalida`.
- **Comunicación a la AC**: la nota (fecha, no anterior a la decisión ni posterior a hoy, y número de nota o expediente) con su constancia en PDF, JPEG o PNG de hasta 20 MB, que tiene que ser del tipo declarado. La constancia se sube al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo en modo compliance (REQ-PLA-008); el registro guarda clave, versión, huella, tamaño y lo que se comunicó (decisión y sistema). Se comunica la versión de la decisión que vio la persona: si cambió, 409.
- **Comunicación vigente**: la última comunicación (por fecha de la nota, y a igual fecha por orden de registro) informó la decisión y el sistema actuales; los hitos se cumplen con la primera de la racha final de comunicaciones que los informaron. Si la línea cambia de decisión o de sistema después de comunicar, o vuelve a una que ya había comunicado antes de otra, hace falta comunicar de nuevo (contrato 5.2.2 inc. 2).
- **Reloj** (`@crm/plazos`, hora argentina): desde la firma, el día 120 (PBCG 3.2.11) vence al final de ese día y la TdP, al final del día anterior. Cada respuesta trae el estado de los dos hitos (`en_curso`, `por_vencer` desde 30 días antes, `vencido` o `cumplido` con la comunicación vigente). La tarea `trafico.avisos-de-comunicacion` corre todos los días a las 6:23.
- **Avisos** (`trafico.avisos_de_comunicacion`), a cada línea sin comunicación vigente:
  - **Antes de cada hito**, 30 y 7 días, un aviso por umbral. Es un **umbral propio**: el pliego fija el plazo, no la anticipación. Son días civiles hasta el último día para comunicar (para la TdP, el anterior a ella); T1-387 fija los mismos para STC.
  - **Vencido cada hito** (desde el día 121 y desde el día de la TdP), uno por hito cada día hábil administrativo (`calendarioAdministrativo` de `@crm/plazos`; sin los feriados puente ni los asuetos, que se cargan por año) mientras siga así.
  - **Toda línea de la concesión avisa**, tenga o no la decisión cargada, con la firma y la TdP de la concesión. `falta` dice `decision` (no hay registro, o hay uno sin decisión tomada) o `comunicacion`. Si las fechas del registro de la línea son otras, se usan las de la concesión y la diferencia queda en el log del worker (`warn`). Una decisión de otra empresa o de una línea que no se pasó sigue avisando con sus propias fechas.
  - Cada aviso se guarda una sola vez por línea (índices únicos: hito, umbral y vencimiento, o hito y día), también con dos corridas a la vez, y se audita y se publica en la misma transacción. Con otras fechas, el hito nuevo vuelve a avisar.

## Hora de la toma de posesión de cada línea (REQ-TRA-001)

Contrato 5.5.2 y 7.1.1; técnico 9.1.1 a 9.1.3. Cada línea tiene un solo instante de toma de posesión: separa la circulación propia de la de BCyL.

- **La fecha es la del acta confirmada de la red** (`actaDeLaRed`). Se lee una sola vez, al cargar la hora, en READ COMMITTED y en este orden: candado propio de la línea, lectura del acta (toma el candado de la red y espera a una confirmación en curso), comparación, y recién ahí se escribe y se audita. Sin acta confirmada, 409 `sin-acta-confirmada`; con otra fecha, 409 `fecha-distinta-de-la-del-acta`; sin el puerto, 503 `acta-de-la-red-sin-conexion`; si la lectura falla, sale su error. Quedan guardadas la fecha y la referencia del acta. Confirmar no la vuelve a leer: el acta confirmada no cambia.
- **La hora la carga la concesionaria con su respaldo**, el documento que la dice, escrito como texto. El pliego no la da y nunca se completa sola: ni con 00:00 ni con la de la configuración. «Interpretación: validar con el asesor».
- **La confirma otra persona** (403 `separacion-de-funciones` si es la misma, también con el id en otras mayúsculas o con espacios) y ahí rige. Una hora sin confirmar por línea (409); se descarta con motivo, también quien la cargó.
- **Cambiarla** exige motivo (422) y la misma confirmación. `tomas_de_posesion` tiene una fila por línea, que sube de versión; los pedidos confirmados son el historial.
- **Quién escribe:** rol `concesionario`, sin `subcontratista` ni `operador` sumados, y de la empresa concesionaria. Los demás, 403; en las rutas por id, 404 si está fuera de su alcance.
- **Diferencia con la configuración:** si el instante no es el de `CONCESION_TOMA_DE_POSESION`, manda el de la línea y las respuestas traen `diferenciaConLaConfiguracion` (la configurada y los segundos). No bloquea. Va solo en las respuestas: no se guarda ni sale en la auditoría ni en los eventos, porque se calcula con la configuración del momento.
- **Anterior o posterior:** `respectoDeLaToma(hecho, tomaDePosesion)`, en el dominio, compara la hora del hecho, no la de carga. El mismo instante de la toma ya es posterior. Quien la necesite lee `tomas_de_posesion`, nunca el acta.
- **Lo que llega antes de fijar la hora** se guarda como «pendiente de la toma de posesión», con la hora del hecho y la de carga. Al fijarla, lo posterior pasa a ser propio y lo anterior queda de BCyL. Lo implementa T2-05, con las circulaciones.
- No reemplaza la `tomaDePosesion` de la decisión del sistema, que es una fecha civil prevista para el reloj de la comunicación.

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
| `GET /trafico/avisos-de-comunicacion` | leer `trafico.decision-de-sistema` | Avisos de la empresa del usuario, dentro de su alcance de líneas; solo su concesionario (los demás roles, 403), por `linea`, paginado (`despuesDe` es el `siguiente` opaco de la página anterior, 400 si no; `limite` hasta 200). Primero los de las líneas que hoy no tienen comunicación vigente (`resuelto: false`) y, en cada grupo, los últimos emitidos. `restanteDias` se cuenta a hoy: negativo si el hito ya pasó |
| `GET /trafico/tomas-de-posesion` | leer `trafico.toma-de-posesion` | La que rige en cada línea del alcance, por `linea`; a lo sumo tres, sin páginas |
| `GET /trafico/tomas-de-posesion/:id` | leer `trafico.toma-de-posesion` | Una; 404 si no existe o es de otro alcance |
| `GET /trafico/pedidos-de-toma-de-posesion` | leer `trafico.pedido-de-toma-de-posesion` | Las horas cargadas del alcance, las últimas primero, por `linea` y `estado`, en páginas (`despuesDe` es el id de la última, `limite` hasta 200) |
| `POST /trafico/pedidos-de-toma-de-posesion` | escribir `trafico.pedido-de-toma-de-posesion` | Carga la hora: `{ linea, fechaDelActa, hora, respaldo, motivo? }`. Queda pendiente |
| `GET /trafico/pedidos-de-toma-de-posesion/:id` | leer `trafico.pedido-de-toma-de-posesion` | Una hora cargada, con su `linea` |
| `POST /trafico/pedidos-de-toma-de-posesion/:id/confirmacion` | escribir `trafico.pedido-de-toma-de-posesion` | La confirma otra persona; responde la toma de posesión que rige |
| `POST /trafico/pedidos-de-toma-de-posesion/:id/descarte` | escribir `trafico.pedido-de-toma-de-posesion` | La descarta, con motivo |

Las siete de la toma de posesión se montan solo con el puerto `tomaDePosesion`.

Separación de funciones (contrato 5.2.1 inc. 7 y 5.2.2 inc. 2): el alta, la edición y la comunicación a la AC exigen además, en el caso de uso, que el usuario sea el concesionario dueño de la decisión (`exigirConcesionario` en `aplicacion/comun.ts`, después de `exigir`): rol `concesionario`, sin `subcontratista` ni `operador` sumados, y de la misma empresa que la decisión. Un operador o un subcontratista que ve la decisión, aun en su propia empresa, un usuario que suma alguno de esos roles al de concesionario y un concesionario de otra empresa con la decisión en su alcance reciben 403; fuera de su alcance sigue siendo 404. En el alta, el alcance y el rol se controlan antes que el cuerpo (`preValidation` con `exigirPermisoDeAlta`): quien no puede registrar recibe 404 o 403, nunca un 400 o un 422.

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`trafico.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): los registros del sistema de tráfico se conservan todo el plazo (técnico 9.2.5). REQ-TRA-002 no pide una fecha de conservación propia, así que las tablas no llevan `conservar_hasta`.
- Cada tabla lleva `empresa_id` y, decisiones y avisos, `linea`, con índice (contrato 7.2.10.2); ninguna lleva ramal: la decisión es de la línea entera. La base rechaza el cambio de `empresa_id` de una decisión (`trafico.empresa_inmutable()`) y cualquier `UPDATE` de una comunicación o un aviso (`trafico.rechazar_cambio()`).
- La migración `0003-avisos-de-lo-vencido-y-sin-decision.sql` admite el aviso sin decisión (`decision_id` nulo) y el de lo vencido (`umbral_dias` nulo y `avisado_el`), y pasa la unicidad de la decisión a la línea. Los avisos anteriores quedan como estaban, con `falta` nulo; un umbral que ya avisaron no se repite.
- `pedidos_de_toma_de_posesion` y `tomas_de_posesion` (migración `0004-toma-de-posesion-por-linea.sql`) llevan empresa y línea, sin ramal. La base exige que la hora sea del día argentino del acta, que un pedido nazca pendiente y termine una vez, que lo confirme otra persona, y que lo que rige sea idéntico a su pedido confirmado y suba una versión por vez. `crm_app` tiene `select`, `insert` y `update` sobre las dos.
- `crm_app` tiene `select`, `insert` y `update` sobre decisiones, y `select` e `insert` sobre comunicaciones y avisos.

## Textos escritos a mano en la auditoría y en los eventos

T1-503; REQ-PLA-003 y REQ-PLA-011; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6. La auditoría no se corrige ni se borra y sale entera en la exportación final, también en la pedida sin los datos reservados. El módulo le escribe los textos libres de la tabla. Todos quedan **en claro**, porque ninguno está para nombrar a una persona, y la ayuda del campo en OpenAPI pide no escribir nombres ni datos de personas:

| Campo | Qué es | Auditoría | Eventos |
| --- | --- | --- | --- |
| `fundamento` | Licencias, certificaciones y adecuaciones que respaldan la decisión (contrato 5.2.1 inc. 7 y 7.7.2) | Alta y edición, en `antes` y `despues` | `trafico.decision-del-sistema-registrada` y `-actualizada` |
| `sistema` | Nombre del sistema de tráfico (contrato 7.7.2) | Alta, edición y comunicación a la AC | Los dos anteriores y `trafico.sistema-comunicado-a-la-ac` |
| `referencia` | Número de la nota o del expediente con que se comunicó a la AC (contrato 5.2.2 inc. 2) | Comunicación a la AC, y las comunicaciones ya hechas en cada edición | `trafico.sistema-comunicado-a-la-ac` |
| `respaldo` | El documento que dice la hora de la toma de posesión (contrato 5.5.2) | Carga, confirmación y descarte | Los tres de la toma de posesión |
| `motivo` | Por qué se cambia la hora que rige | Carga, confirmación y descarte | Los tres de la toma de posesión |
| `motivoDelDescarte` | Por qué se descarta una hora sin confirmar | Descarte | `trafico.toma-de-posesion-descartada` |

- El resto son ids, listas cerradas, fechas, versiones y, de la constancia, su clave, su tipo, su tamaño y su huella. El contenido de la constancia, que puede nombrar a quien la firma, está solo en el almacén. Quien registra figura con el id de su usuario, sin el nombre.
- Los avisos del reloj no llevan ningún texto escrito a mano.
- La ayuda es un pedido, no un control: un nombre escrito en uno de esos campos no se detecta y queda en la auditoría.
- Un campo de texto nuevo se clasifica antes de sumarlo. Lo que suele nombrar a una persona, y lo dudoso, va a una tabla reservada del módulo y la auditoría lleva su id. `src/http/textosDeLaAuditoria.test.ts` (y `tomaDePosesion.test.ts`, para sus rutas) falla si un cuerpo suma un texto libre que no está en su lista.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_TRAFICO`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento tiene un campo para datos personales ni lleva el contenido de la constancia: va su huella. `fundamento`, `sistema` y `referencia` los escribe una persona y salen en claro (sección anterior). Las fechas van como `AAAA-MM-DD`.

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

### `trafico.comunicacion-del-sistema-pendiente` · versión 2

Lo publica la tarea `trafico.avisos-de-comunicacion` cuando una línea sin comunicación vigente llega a 30 o 7 días de un hito y, vencido el hito, una vez por día hábil (REQ-TRA-002). Lo usan las notificaciones. La versión 2 (T1-388) suma `falta` y admite `decisionId` y `umbralDias` nulos; la versión 1 ya no se publica (no tenía suscriptores). Datos: los campos comunes, con `decisionId` nulo si la línea no tiene nada cargado, más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `avisoId` | string | Id del aviso (`avt_…`) |
| `hito` | `dia-120` \| `toma-de-posesion` | Qué vence |
| `falta` | `decision` \| `comunicacion` | Si falta tomar la decisión o solo comunicarla |
| `umbralDias` | number \| null | 30 o 7; `null` si el hito ya venció |
| `venceEl` | string | Último día para comunicar por este hito |
| `restanteDias` | number | Días civiles que faltan al emitir el aviso; negativo si el hito ya venció |

Reservados: ninguno.

### `trafico.toma-de-posesion-cargada` · versión 1

Lo publica la carga de la hora de la toma de posesión de una línea, o de su cambio, todavía sin confirmar (REQ-TRA-001; contrato 5.5.2). Datos: `empresaId`, `linea` y:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pedidoId` | string | Id de la hora cargada (`ptp_…`) |
| `version` | number | La versión que deja si se confirma; 1 la primera vez |
| `fechaDelActa` | string | La del Acta de TdP que confirmó la red |
| `referenciaDelActa` | string | La de esa acta |
| `tomaDePosesion` | string | El instante, en la hora oficial argentina (`2027-03-01T10:30:00-03:00`) |
| `respaldo` | string | El documento que respalda la hora |
| `motivo` | string \| null | Por qué se cambia la que rige |

Reservados: ninguno.

### `trafico.toma-de-posesion-fijada` · versión 1

Lo publica la confirmación de otra persona: desde acá rige (REQ-TRA-001). Datos: los de `trafico.toma-de-posesion-cargada`, más `tomaDePosesionId` (string: `tdp_…`, el mismo en todos los cambios de la línea) y `anterior` (string \| null: el instante que regía; `null` la primera vez).

Reservados: ninguno.

### `trafico.toma-de-posesion-descartada` · versión 1

Lo publica el descarte de una hora sin confirmar (REQ-TRA-001). Datos: los de `trafico.toma-de-posesion-cargada`, más `motivoDelDescarte` (string).

Reservados: ninguno.
