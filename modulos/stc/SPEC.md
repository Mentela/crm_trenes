# Módulo de integración con el control de trenes (STC)

Paquete `@crm/stc`, esquema `stc`. Registra qué sistema de control de tráfico está conectado en cada línea (el STC de Belgrano Cargas y Logística, un sistema alternativo o el simulador), con la licencia o el contrato que lo respalda, su vigencia y la fecha desde la que rige; avisa el vencimiento de la licencia y dice si la configuración permite arrancar en producción. Más adelante suma el adaptador con interfaz propia (REQ-STC-001), el simulador (REQ-STC-003) y la frontera con la seguridad vital (REQ-STC-004). Requisitos: [plan/requisitos/STC.md](../../plan/requisitos/STC.md). Fuentes: contrato 5.2.1 inc. 7 y 7.7.2; PBCP Belgrano anexo 4; anexo IV 5.5; contrato 24.3.3.

Todo lo del STC lo aprueba una persona (`requiere_humano`): las PR del módulo llevan la etiqueta `requiere-humano`.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos (`catalogos.ts`), validación del sistema conectado (`sistemaConectado.ts`), avisos de la licencia con el reloj de `@crm/plazos` (`licencia.ts`), control del arranque (`arranque.ts`) y fecha de conservación (`conservacion.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`sistemas.ts`, `avisos.ts`); la lectura para el arranque (`arranque.ts`) |
| `src/http/` | `crearPluginDeStc(dependencias)`: el plugin de Fastify que monta `apps/api` (T1-84), con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (T1-85) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos y la regla pura del arranque |

## Montaje

- `crearPluginDeStc({ db, concesion })` (`@crm/stc/http`): `db` es el Kysely de la base única; `concesion` es `{ finDeConcesion }` (`AAAA-MM-DD`), de la configuración de la app.
- `tareas` y `suscriptores` (`@crm/stc/worker`): la tarea `stc.avisos-de-licencia` corre todos los días a las 6:17 de Buenos Aires.
- `evaluarConfiguracionDeArranque(db, { empresa, ahora, lineas? })` (`@crm/stc/arranque`): lo que `apps/api` llama al arrancar en producción (T1-84). Devuelve `{ permite, problemas[] }`, con la línea, el motivo (`sin-sistema`, `simulador`, `instrumento-vencido`, `instrumento-no-vigente`) y un detalle para el mensaje.

## Sistema conectado de cada línea (REQ-STC-002)

- **Línea**: `belgrano`, `san-martin` o `urquiza`. El sistema conectado es de la línea entera: no tiene ramal.
- **Tipo**: `stc_bcyl` (el STC de BCyL), `alternativo` o `simulador` (contrato 5.2.1 inc. 7 y 7.7.2).
- **Instrumento**: un STC de BCyL o un sistema alternativo lleva su licencia o su contrato (`tipo`, `referencia`, `vigenteDesde`, `venceEl`, el último día de vigencia); el simulador, ninguno (`null`). La base lo exige también.
- **Rige desde**: la fecha desde la que rige la configuración en la línea.
- Un sistema conectado por empresa y línea: cambiar de sistema o renovar la licencia es una edición con `version` (409 si es vieja), auditada con el antes y el después.
- Las faltas salen todas juntas en un 422 `sistema-conectado-invalido` con `errores[]` por campo.

### Avisos de vencimiento

Con el reloj de `@crm/plazos` (días corridos, hora argentina), la licencia o el contrato avisa desde el día en que faltan 90 días, y otra vez desde el día en que faltan 30. Cada aviso (sistema, referencia, vencimiento y umbral) se guarda una vez en `stc.avisos_de_licencia`, se audita y publica `stc.licencia-por-vencer`; correr la tarea de nuevo no lo repite, y una licencia renovada vuelve a avisar. Una licencia ya vencida no avisa: la frena el control del arranque.

### Control del arranque

La configuración permite arrancar en producción si en cada línea el sistema que rige (el de `rigeDesde` más reciente que ya empezó) es real y su instrumento está vigente a la fecha civil argentina. Falla con el simulador, sin sistema, con el instrumento vencido o que todavía no empezó (contrato 7.7.2; anexo IV 5.5).

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /stc/sistemas-conectados` | leer `stc.sistema-conectado` | Listado filtrado por el alcance en SQL (empresa y línea; un usuario restringido a ramales no ve registros de línea entera), por `linea`, paginado por id (`despuesDe`, `limite` hasta 200) |
| `POST /stc/sistemas-conectados` | escribir `stc.sistema-conectado` | Alta; la empresa es la del usuario y la línea tiene que estar en su alcance (si no, 404); 409 si la línea ya tiene sistema |
| `GET /stc/sistemas-conectados/:id` | leer `stc.sistema-conectado` | Detalle; 404 si no existe o es de otro alcance |
| `PATCH /stc/sistemas-conectados/:id` | escribir `stc.sistema-conectado` | Cambio con `version`; la empresa no cambia y una línea nueva también pasa por `exigir` |

## Datos

- Toda tabla del esquema rechaza `DELETE` y `TRUNCATE` en la base (`stc.rechazar_borrado()`, migración `0001-inalterabilidad.sql`) y lleva `conservar_hasta`: fin de la concesión más 10 años (contrato 24.3.3). Un aviso se conserva lo mismo que el sistema que lo originó.
- Cada tabla lleva `empresa_id` y `linea`, con índice (contrato 7.2.10.2). La base rechaza el cambio de `empresa_id` (`stc.empresa_inmutable()`) y cualquier `UPDATE` de un aviso (`stc.rechazar_cambio()`).
- `crm_app` tiene `select`, `insert` y `update` sobre `sistemas_conectados`, y `select` e `insert` sobre `avisos_de_licencia`.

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

Lo publica cada cambio del sistema conectado de una línea. Datos: los mismos de `stc.sistema-conectado-registrado`, ya con el cambio, más `cambios` (string[]: los campos que cambiaron) y `version` (number: la versión después del cambio).

Reservados: ninguno.

### `stc.licencia-por-vencer` · versión 1

Lo publica la tarea `stc.avisos-de-licencia` cuando una licencia o un contrato entra en los 90 o en los 30 días previos a su vencimiento (REQ-STC-002), una vez por umbral. Datos:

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
| `restanteDias` | number | Días civiles que faltan al emitir el aviso |

Reservados: ninguno.
