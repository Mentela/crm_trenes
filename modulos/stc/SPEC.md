# Módulo de integración con el control de trenes (STC)

Paquete `@crm/stc`, esquema `stc`. Registra qué sistema de control de tráfico está conectado en cada línea (el STC de Belgrano Cargas y Logística, un sistema alternativo o el simulador), con la licencia o el contrato que lo respalda, su vigencia y la fecha desde la que rige; avisa la licencia que vence, la vencida y la línea que llega a la TdP sin un sistema real con su licencia vigente, y dice si la configuración permite operar cada línea en producción. Más adelante suma el adaptador con interfaz propia (REQ-STC-001), el simulador (REQ-STC-003) y la frontera con la seguridad vital (REQ-STC-004). Requisitos: [plan/requisitos/STC.md](../../plan/requisitos/STC.md). Fuentes: contrato 5.2.1 inc. 7 y 7.7.2; PBCP Belgrano anexo 4; anexo IV 5.5; contrato 24.3.3.

Todo lo del STC lo aprueba una persona (`requiere_humano`): las PR del módulo llevan la etiqueta `requiere-humano`.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos (`catalogos.ts`), validación del sistema conectado (`sistemaConectado.ts`), avisos de la licencia por vencer con el reloj de `@crm/plazos` (`licencia.ts`), avisos de la línea que no puede operar (`avisosDeLinea.ts`), control del arranque (`arranque.ts`) y fecha de conservación (`conservacion.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`sistemas.ts`, `renovaciones.ts`, `avisos.ts`, `avisosDeLinea.ts`); la lectura de los avisos (`lecturaDeAvisos.ts`), la del historial de instrumentos (`lecturaDeRenovaciones.ts`) y la del arranque (`arranque.ts`) |
| `src/http/` | `crearPluginDeStc(dependencias)`: el plugin de Fastify que monta `apps/api` (T1-84), con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `crearTareasDeStc`: `apps/worker` registra los suscriptores y las tareas que arma esa función (T1-85, T1-389) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos y la regla pura del arranque |

## Montaje

- `crearPluginDeStc({ db, concesion })` (`@crm/stc/http`): `db` es el Kysely de la base única; `concesion` es `{ finDeConcesion }` (`AAAA-MM-DD`), de la configuración de la app.
- `suscriptores` y `crearTareasDeStc({ empresa, lineas, tomaDePosesion, reloj?, calendario? })` (`@crm/stc/worker`): la tarea `stc.avisos-de-licencia`, que corre todos los días a las 6:17 de Buenos Aires y emite todos los avisos. `apps/worker` registra lo que arma `crearTareasDeStc`, con los datos de la concesión de su configuración (T1-389). `tomaDePosesion` es la fecha civil argentina `AAAA-MM-DD`; admite también `firmaDelContrato`, que no usa, para pasar el mismo objeto que a tráfico. `calendario` son los días hábiles de los avisos diarios (por omisión, `calendarioAdministrativo()`); lleva la misma forma y el mismo valor que en `crearTareasDeTrafico`: pasales el mismo a los dos.
- `evaluarConfiguracionDeArranque(db, { empresa, ahora, lineas? })` (`@crm/stc/arranque`): lo que `apps/api` usa en producción para saber qué líneas no pueden operar (T1-84; ADR 0019). Devuelve `{ permite, problemas[] }`, con la línea, el motivo (`sin-sistema`, `simulador`, `instrumento-vencido`, `instrumento-no-vigente`, `renovacion-en-otra-configuracion`) y un detalle para el mensaje.

## Sistema conectado de cada línea (REQ-STC-002)

- **Línea**: `belgrano`, `san-martin` o `urquiza`. El sistema conectado es de la línea entera: no tiene ramal.
- **Tipo**: `stc_bcyl` (el STC de BCyL), `alternativo` o `simulador` (contrato 5.2.1 inc. 7 y 7.7.2).
- **Instrumento**: un STC de BCyL o un sistema alternativo lleva su licencia o su contrato (`tipo`, `referencia`, `vigenteDesde`, `venceEl`, el último día de vigencia); el simulador, ninguno (`null`). La base lo exige también.
- **Rige desde**: la fecha desde la que rige la configuración en la línea.
- **Historial de configuraciones** (T1-93): cada sistema conectado es una configuración de la línea con su fecha desde la que rige; hay una por empresa, línea y fecha (409 si se repite). Un cambio de sistema que rige más adelante es un alta nueva: no reemplaza a la actual hasta esa fecha. Una edición con `version` (409 si es vieja) corrige una configuración, auditada con el antes y el después.
- **Historial de instrumentos** (T1-93): la renovación de la licencia o el contrato se carga por adelantado en `renovaciones` del sistema (`POST …/renovaciones`), con su vigencia, sin tocar el instrumento del alta ni la versión del sistema. A cada fecha rige el instrumento cuya vigencia la cubre (si se superponen, el que vence más tarde). Una renovación no se borra: se corrige con versión. El simulador no lleva renovaciones, y un sistema con renovaciones no pasa a ser el simulador (422 en `renovaciones`; la base también lo rechaza, aun con dos transacciones a la vez: T1-121, migración `0004`).
- **Renovaciones al cambiar la configuración** (T1-121): las renovaciones son de la configuración en la que se cargaron; una configuración nueva de la línea (un alta con otra fecha desde la que rige) no las hereda: se cargan de nuevo en ella. El pliego no lo dice (contrato 7.7.2 solo pide licencias vigentes para el sistema que opera), así que se eligió lo conservador: una licencia cargada para una configuración no se da por buena para otra, que puede ser otro sistema. **Decisión pendiente de confirmar por una persona** (tiene que quedar en `plan/decisiones.md`). Si la renovación vigente está cargada solo en otra configuración de la línea, el arranque no dice «instrumento vencido»: falla con `renovacion-en-otra-configuracion` y dice dónde está cargada. Los avisos siguen la misma regla: avisan el vencimiento del instrumento de la configuración que rige.
- **Corrección de la línea** (T1-121): si una edición cambia la línea de un sistema, sus renovaciones la siguen (clave foránea `on update cascade`); cada una sube de versión, queda auditada con el antes y el después y publica `stc.renovacion-actualizada` con `cambios: ["linea"]`.
- **Separación de funciones** (T1-93): dar de alta o corregir el sistema conectado y sus instrumentos exige el rol `concesionario` (contrato 5.2.1 inc. 7 y 7.7.2: elegir y documentar el sistema es del concesionario). Un operador o un subcontratista recibe 403 antes de buscar el registro; la CNRT, que no escribe, también.
- Las faltas salen todas juntas en un 422 `sistema-conectado-invalido` con `errores[]` por campo.

### Avisos de vencimiento

Con el reloj de `@crm/plazos` (días corridos, hora argentina), la licencia o el contrato avisa desde el día en que faltan 90 días, y otra vez desde el día en que faltan 30. Si se ve por primera vez con 30 días o menos, sale solo el aviso de 30. Se avisa el instrumento vigente a la fecha de la configuración que rige en la línea, aunque ya esté cargada la renovación; si la línea ya queda cubierta el día siguiente al vencimiento (la renovación, o un sistema nuevo con su instrumento, ya rige desde el vencimiento), no se avisa. Cada aviso (sistema, referencia, vencimiento y umbral) se guarda una vez en `stc.avisos_de_licencia`, se audita y publica `stc.licencia-por-vencer`; correr la tarea de nuevo no lo repite, y la renovación avisa cuando le toca. Los 90 y 30 días son un umbral propio: el pliego pide la licencia vigente (contrato 7.7.2), no la anticipación del aviso.

### Avisos de una línea que no puede operar (T1-387)

- **Licencia o contrato vencido**: desde el día siguiente al vencimiento, si ningún otro instrumento cubre la línea, un aviso por día hábil administrativo (calendario de `@crm/plazos`) mientras siga así. Deja de avisar el día que rige una renovación o un sistema nuevo con su instrumento; cargarlos con una fecha futura no lo calla. Una renovación cargada en otra configuración no cubre la línea, así que tampoco lo calla. Avisa en toda línea con un sistema cargado, de cualquier empresa, como los de 90 y 30 días.
- **Simulador, sin sistema o sin instrumento vigente**: cada línea de la concesión avisa desde 30 y desde 7 días antes de la TdP, una vez por umbral, y desde la TdP una vez por día hábil mientras siga así (contrato 5.2.1 inc. 7; anexo IV 5.5). Antes de la TdP se mira qué va a regir ese día: un sistema real ya cargado que rige desde la TdP, con su licencia o su contrato vigente ese día, resuelve la línea. Los 30 y 7 días son un umbral propio, con el mismo valor y la misma cuenta que en tráfico (REQ-TRA-002): días civiles hasta el último día antes de la TdP. Si la TdP cambia, los umbrales vuelven a avisar.
- Cada aviso se guarda en `stc.avisos_de_linea`, se audita y publica `stc.licencia-vencida` o `stc.linea-sin-sistema` en la misma transacción. La base admite uno por umbral y uno por línea y día, así que correr la tarea de nuevo, o dos a la vez, no lo repite.
- El calendario tiene los feriados nacionales que calcula `@crm/plazos`; los puentes y asuetos que se fijan cada año no están cargados: esos días avisa igual.
- **Un aviso por situación**: decide `problemaDeLinea`, la misma regla por la que la API responde 503, así que desde la TdP toda línea de la concesión que no puede operar tiene exactamente un aviso por día hábil. Si algún instrumento venció, el de vencimiento. Si no, el de línea sin sistema, con su motivo: `sin-sistema`, `simulador` o `instrumento-no-vigente` (el sistema es real, pero su licencia o su contrato no empezó, o la renovación vigente está cargada en otra configuración). Antes de la TdP, un instrumento que vence antes de esa fecha no suma los de 30 y 7 días: ya tiene los de vencimiento. La excepción es el que vence antes de que su configuración empiece a regir, que no tendría ningún otro aviso: sale con `instrumento-no-vigente`.

**Sin resolver** (`GET …/avisos`): un aviso es una constancia y no cambia; si sigue sin resolver se calcula al leer. Uno de vencimiento sigue sin resolver mientras ese vencimiento sea el que hay que cubrir (vence y nada sigue, o venció y nada lo reemplazó). Uno de línea sin sistema, mientras la línea no haya tenido desde entonces un sistema real con su instrumento vigente (antes de la TdP, para ese día); cargar un sistema cuya licencia no empezó no lo resuelve. Si pasa a ser un vencimiento, sigue el aviso de vencimiento. Si la TdP cambia, los de la TdP anterior quedan resueltos: la lectura los distingue cuando la app le pasa la TdP vigente (`tomaDePosesion` en las dependencias). Volver a la misma situación más adelante emite avisos nuevos y no reabre los viejos.

### Si una línea falla (T1-684)

- Cada línea corre aparte, en los tres recorridos: si una falla, por ejemplo porque la base rechaza un dato, las demás avisan igual. Lo mismo entre las dos funciones de la tarea: si la primera falla entera, la segunda corre.
- Al terminar, la tarea lanza lo que falló y el trabajo se reintenta. El reintento emite solo lo que faltó.
- El log del worker lleva una línea por falla, con `aviso`, `empresaId`, `linea` y el resumen del error (`falla`). Ni el log ni el error que se lanza (`AvisosSinSalir`) llevan el mensaje de la base, que puede citar la fila. Si todas las fallas son la auditoría ocupada, se lanza ese mismo error (`auditoria-ocupada`).

### Qué día es cada fecha (T1-684)

Un aviso puede salir en un reintento, después de la medianoche del día en que tenía que salir (T1-667). Ahí difieren:

| Dato | Qué día es |
| --- | --- |
| `restanteDias` de los tres eventos | Contado desde el día en que el aviso tenía que salir |
| `avisadoEl` (ruta) de `licencia-vencida` y `linea-sin-sistema` | El día en que tenía que salir: es la clave de «uno por día hábil» |
| `avisadoEl` (ruta) de `licencia-por-vencer` | El día en que salió |
| `restanteDias` (ruta) | Contado desde hoy, al leer |

La hora real en que salió queda en `avisado_en`, en las dos tablas, y en la auditoría.

### Control del arranque

La API arranca siempre: si la configuración de una línea no sirve, sus rutas de operación de STC y de tráfico responden 503 `stc-no-habilitado` y las otras líneas siguen (ADR 0019). La configuración sirve (`permite`) si en cada línea el sistema que rige (el de `rigeDesde` más reciente que ya empezó) es real y alguno de sus instrumentos (el del alta o una renovación) está vigente a la fecha civil argentina. Falla con el simulador, sin sistema, con el instrumento vencido (el último que venció), con la renovación vigente cargada en otra configuración de la línea y no en la que rige (T1-121) o con el instrumento que todavía no empezó (contrato 7.7.2; anexo IV 5.5). Así, la renovación cargada un mes antes no traba la línea y empieza a contar cuando vence la actual.

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /stc/sistemas-conectados` | leer `stc.sistema-conectado` | Listado filtrado por el alcance en SQL (empresa y línea; un usuario restringido a ramales no ve registros de línea entera), por `linea`, paginado por id (`despuesDe`, `limite` hasta 200) |
| `POST /stc/sistemas-conectados` | escribir `stc.sistema-conectado` | Alta de una configuración, solo el concesionario (si no, 403); la empresa es la del usuario y la línea tiene que estar en su alcance (si no, 404); 409 si la línea ya tiene una que rige desde esa fecha |
| `GET /stc/sistemas-conectados/avisos` | leer `stc.sistema-conectado` | Avisos de la empresa del usuario (los de 90 y 30 días y los de una línea que no puede operar), en las líneas de su alcance; solo el concesionario (si no, 403). Los que siguen sin resolver primero (`sinResolver`) y, en cada grupo, el más nuevo antes; paginado con cursor opaco (`despuesDe`, 400 si no es el `siguiente` de una página; `limite` hasta 200). Está bajo la configuración, que no se corta en modo degradado (ADR 0019) |
| `GET /stc/sistemas-conectados/:id` | leer `stc.sistema-conectado` | Detalle con `renovaciones`; 404 si no existe o es de otro alcance |
| `PATCH /stc/sistemas-conectados/:id` | escribir `stc.sistema-conectado` | Corrección con `version`, solo el concesionario; la empresa no cambia y una línea nueva también pasa por `exigir` y mueve las renovaciones del sistema, con un evento por cada una |
| `POST /stc/sistemas-conectados/:id/renovaciones` | escribir `stc.sistema-conectado` | Carga la renovación del instrumento con su vigencia, solo el concesionario; 404 fuera de alcance, 409 si ya está cargada (misma referencia y vencimiento), 422 si es el simulador |
| `PATCH /stc/sistemas-conectados/:id/renovaciones/:renovacionId` | escribir `stc.sistema-conectado` | Corrige una renovación con `version`, solo el concesionario |

## Datos

- Toda tabla del esquema rechaza `DELETE` y `TRUNCATE` en la base (`stc.rechazar_borrado()`, migración `0001-inalterabilidad.sql`) y lleva `conservar_hasta`: fin de la concesión más 10 años (contrato 24.3.3). Un aviso o una renovación se conservan lo mismo que el sistema que los originó; el aviso de una línea sin ningún sistema no tiene de dónde tomar la fecha y queda sin límite (`null`).
- Cada tabla lleva `empresa_id` y `linea`, con índice (contrato 7.2.10.2). La base rechaza el cambio de `empresa_id` (`stc.empresa_inmutable()`), el de `id`, `registrado_por`, `registrado_en` y `conservar_hasta` (`stc.constancia_inmutable()`, migración `0003`) y cualquier `UPDATE` de un aviso (`stc.rechazar_cambio()`).
- `renovaciones` (migración `0003`): referencia al sistema por (`sistema_id`, `empresa_id`, `linea`), así lleva siempre su empresa y su línea y lo sigue si se corrige la línea; una por sistema, referencia y vencimiento; no se pasa a otro sistema ni se carga sobre el simulador (`stc.renovacion_de_sistema_real()`, que desde la migración `0004` bloquea el sistema `FOR SHARE` para que una carga y un cambio a simulador simultáneos no se salteen), y un sistema con renovaciones no pasa a ser el simulador (`stc.simulador_sin_renovaciones()`).
- `crm_app` tiene `select`, `insert` y `update` sobre `sistemas_conectados` y `renovaciones`, y `select` e `insert` sobre `avisos_de_licencia` y `avisos_de_linea`.
- `avisos_de_linea` (migración `0005`): un aviso por empresa, línea, fecha límite y umbral, y uno por empresa, línea y día para los que no tienen umbral (dos índices únicos parciales); cada motivo lleva sus datos (`CHECK`). No toca `avisos_de_licencia`.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_STC`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento lleva datos personales. Las fechas sin hora van como `AAAA-MM-DD`.

### `stc.sistema-conectado-registrado` · versión 1

Lo publica el alta del sistema conectado de una línea (REQ-STC-002). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `sistemaId` | string | Id del sistema conectado (`sco_…`) |
| `empresaId` | string | Empresa dueña del registro (contrato 7.2.10.2) |
| `linea` | string | `belgrano`, `san-martin` o `urquiza` |
| `tipo` | `stc_bcyl` \| `alternativo` \| `simulador` | Sistema conectado |
| `nombre` | string | Nombre del sistema o de su proveedor |
| `instrumento` | `{ tipo, referencia, vigenteDesde, venceEl }` \| null | Licencia o contrato con su vigencia; `null` para el simulador |
| `rigeDesde` | string | Desde cuándo rige la configuración (`AAAA-MM-DD`) |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `stc.sistema-conectado-actualizado` · versión 1

Lo publica cada corrección de una configuración del sistema conectado de una línea. Datos: los mismos de `stc.sistema-conectado-registrado`, ya con el cambio, más `cambios` (string[]: los campos que cambiaron) y `version` (number: la versión después del cambio). `instrumento` es el del alta (las renovaciones publican sus propios eventos).

Reservados: ninguno.

### `stc.renovacion-registrada` · versión 1

Lo publica la carga de la renovación de la licencia o el contrato de un sistema conectado (REQ-STC-002), que convive con el instrumento vigente hasta que le toca regir. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `renovacionId` | string | Id de la renovación (`ren_…`) |
| `sistemaId` | string | Sistema conectado al que respalda |
| `empresaId` | string | Empresa dueña (contrato 7.2.10.2) |
| `linea` | string | Línea |
| `tipo` | `licencia` \| `contrato` | Qué instrumento es |
| `referencia` | string | Número o identificación del instrumento |
| `vigenteDesde` | string | Primer día de vigencia (`AAAA-MM-DD`) |
| `venceEl` | string | Último día de vigencia (`AAAA-MM-DD`) |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `stc.renovacion-actualizada` · versión 1

Lo publica cada corrección de una renovación, y la corrección de la línea de su sistema, una vez por cada renovación que se mueve (`cambios: ["linea"]`, T1-121). Datos: los mismos de `stc.renovacion-registrada`, ya con el cambio, más `cambios` (string[]: los campos que cambiaron) y `version` (number: la versión después del cambio).

Reservados: ninguno.

### `stc.licencia-por-vencer` · versión 1

Lo publica la tarea `stc.avisos-de-licencia` cuando el instrumento vigente de una línea entra en los 90 o en los 30 días previos a su vencimiento sin que la línea quede cubierta desde el día siguiente (REQ-STC-002), una vez por umbral. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `avisoId` | string | Id del aviso (`avl_…`) |
| `sistemaId` | string | Sistema conectado cuyo instrumento vence |
| `empresaId` | string | Empresa dueña |
| `linea` | string | Línea |
| `tipoDeInstrumento` | `licencia` \| `contrato` | Qué vence |
| `referencia` | string | Número o identificación del instrumento |
| `venceEl` | string | Último día de vigencia (`AAAA-MM-DD`) |
| `umbralDias` | number | 90 o 30 |
| `restanteDias` | number | Días civiles que faltan, desde el día en que el aviso tenía que salir ([qué día es cada fecha](#qué-día-es-cada-fecha-t1-684)) |

Reservados: ninguno.

### `stc.licencia-vencida` · versión 1

Lo publica la tarea `stc.avisos-de-licencia` cada día hábil mientras una línea tenga vencida la licencia o el contrato sin otro que la cubra (REQ-STC-002, contrato 7.7.2). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `avisoId` | string | Id del aviso (`avs_…`) |
| `sistemaId` | string | Sistema conectado cuyo instrumento venció |
| `empresaId` | string | Empresa dueña |
| `linea` | string | Línea |
| `tipoDeInstrumento` | `licencia` \| `contrato` | Qué venció |
| `referencia` | string | Número o identificación del instrumento |
| `venceEl` | string | Último día de vigencia (`AAAA-MM-DD`) |
| `restanteDias` | number | Días civiles desde `venceEl` hasta el día en que el aviso tenía que salir ([qué día es cada fecha](#qué-día-es-cada-fecha-t1-684)), en negativo |

Reservados: ninguno.

### `stc.linea-sin-sistema` · versión 1

Lo publica la tarea `stc.avisos-de-licencia` cuando una línea de la concesión llega a 30 y a 7 días de la TdP con el simulador, sin sistema o con uno sin licencia ni contrato vigente, y cada día hábil desde la TdP mientras siga así (REQ-STC-002, contrato 5.2.1 inc. 7; anexo IV 5.5). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `avisoId` | string | Id del aviso (`avs_…`) |
| `empresaId` | string | Empresa concesionaria |
| `linea` | string | Línea |
| `motivo` | `sin-sistema` \| `simulador` \| `instrumento-no-vigente` | No tiene ningún sistema conectado, tiene el simulador, o tiene uno real sin una licencia o un contrato vigente |
| `sistemaId` | string \| null | El simulador o el sistema sin instrumento vigente; `null` si no hay ninguno |
| `tomaDePosesion` | string | TdP (`AAAA-MM-DD`) |
| `venceEl` | string | Último día del plazo, el anterior a la TdP (`AAAA-MM-DD`) |
| `umbralDias` | number \| null | 30 o 7; `null` en el aviso de cada día hábil |
| `restanteDias` | number | Días civiles hasta `venceEl`, desde el día en que el aviso tenía que salir ([qué día es cada fecha](#qué-día-es-cada-fecha-t1-684)); negativo, los que pasaron |

Reservados: ninguno.
