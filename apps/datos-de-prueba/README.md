# Datos de prueba

Deja una base **local** con una concesión ficticia, para usar el sistema, mostrarlo y encontrar problemas que los tests no ven. Es solo de desarrollo: producción arranca con una base nueva y nada de esto pasa a ella. `apps/api` y `apps/worker` no dependen de este paquete.

Carga por las rutas de los módulos, con el rol `crm_app` y los usuarios del realm de desarrollo. Quedan la auditoría encadenada y los eventos, igual que en el uso real. Nada se escribe con SQL, salvo la marca de la base.

## Cargar

Hacen falta PostgreSQL y MinIO locales para cargar, y Keycloak para entrar después a la web. Hay que cargar sobre una base nueva, solo con PostGIS y **sin migrar**: la carga la marca como de pruebas y después la migra. Si `pnpm dev`, `pnpm db:migrar` o el worker ya la migraron, no sirve, aunque esté vacía.

```sh
docker compose --profile identidad --profile archivos up -d --wait

docker compose exec -T postgres psql -U crm -d crm -v ON_ERROR_STOP=1 <<'SQL'
create database crm_demo;
\connect crm_demo
create extension postgis;
revoke temporary on database crm_demo from public;
grant connect on database crm_demo to crm_app;
grant connect, create on database crm_demo to crm_migrador;
grant create on database crm_demo to crm_auditoria;
SQL

export NODE_ENV=development
export DATABASE_URL=postgres://crm_app:crm_app@localhost:5432/crm_demo
export DATABASE_URL_MIGRACION=postgres://crm_migrador:crm_migrador@localhost:5432/crm_demo
export ARCHIVOS_S3_BUCKET=crm-pruebas-datos
pnpm --filter @crm/datos-de-prueba cargar
```

Con las mismas variables, `pnpm dev` muestra lo cargado. Sin `ARCHIVOS_S3_BUCKET`, la API busca los PDF en `crm-evidencias` y no los encuentra. Sin `DATABASE_URL` ni `DATABASE_URL_MIGRACION` se usa la base `crm`, que casi siempre ya está migrada y entonces se rechaza.

Opciones, después de `cargar`:

- `--referencia 2026-12-22T12:00:00-03:00`: la fecha desde la que se cuentan hacia atrás todas las demás. Por omisión, ahora. No puede ser futura. Con una fecha vieja, los relojes de 24 h ya vencieron.
- `--semilla otra`: otros kilómetros, trenes y horas.

Repetir la carga no duplica nada, y una carga cortada se completa. Cada suceso se reconoce por la clave de «Otra información útil» o, si alguien la editó, por quién lo registró y la hora en que se lo conoció. Solo si se editaron las dos cosas se vuelve a registrar. Los registros de los demás módulos se reconocen por su clave o, los que son únicos por línea, por la línea. Si alguien edita todos los textos que llevan la clave, un pedido se vuelve a cargar. Lo que cargó una persona no se toca: donde ya hay versiones del SGAS o del acceso, registros de la línea de base o valores del peaje que no son de esta carga, no se agregan los de prueba. Si la carga se cortó y una persona cambió un registro antes de que se comunicara a la AC, a la CNRT o al concedente, no se comunica por ella. Al final, el comando dice qué quedó sin cargar y por qué; repetirlo lo completa cuando se pueda. La base recuerda su semilla y su referencia: para cambiarlas, o para volver a tener relojes corriendo, hay que empezar de nuevo.

La carga le da a `crm_app` permiso para leer la marca (`USAGE` del esquema `datos_de_prueba` y `SELECT` de la tabla), no para cambiarla ni borrarla. Una base cargada antes de que existiera ese permiso lo recibe al repetir la carga con la misma semilla.

## Volver a empezar

```sh
docker compose exec -T postgres psql -U crm -d crm -c 'drop database crm_demo'
```

Después, los pasos de «Cargar». Los PDF quedan retenidos un día en el MinIO local (`ARCHIVOS_RETENCION_DIAS` lo cambia, hasta 7): son de una base que ya no existe y no molestan.

## Cuándo se niega

Se niega sin escribir nada, ni en la base ni en el almacén, si no se cumplen **todas** estas condiciones. No hay opción que las saltee:

- `NODE_ENV` es `development` o `test`. Sin definir, se niega.
- La base escucha en loopback o en un socket unix (`postgres://crm_app:…@localhost/crm?host=/ruta`) y se llama `crm` o `crm_*`.
- `DATABASE_URL` entra como `crm_app`, y `DATABASE_URL_MIGRACION` apunta a la misma base. Se comparan las URL (sin puerto valen 5432, aunque esté `PGPORT`) y, ya conectadas, se comprueba que las dos están en la misma base.
- La base tiene la marca `entorno=pruebas` (`datos_de_prueba.marca`), con la misma semilla y la misma referencia, o está sin migrar, y entonces la marca se crea sola. Sin migrar quiere decir que no tiene ningún esquema, tabla, vista, secuencia ni extensión fuera de lo que traen PostgreSQL y PostGIS. Una base migrada y sin la marca se rechaza aunque esté vacía: así arranca producción.
- El almacén S3 está en loopback, con las credenciales del MinIO de `docker-compose.yml`, un bucket `crm-pruebas-*` y una retención de 1 a 7 días. Con `NODE_ENV=test` acepta también el usuario `crm-pruebas` del S3 que levantan los tests, siempre en loopback. Así no pasa un túnel al almacén de producción.
- Keycloak está en loopback, y ninguna línea tiene un STC que no sea el simulador.

**Si se niega por la base,** el mensaje dice qué encontró. No hay forma de habilitarla: hay que crear una nueva con los pasos de «Cargar», con otro nombre, y ponerlo en `DATABASE_URL` y `DATABASE_URL_MIGRACION`. La base rechazada queda como estaba.

**Si el destino cambia durante la carga** (se levanta un túnel en el mismo puerto), la carga se corta. Cada conexión nueva se controla antes de usarla: tiene que llegar a la base que se admitió, y la de la aplicación tiene que entrar como `crm_app`. En la otra base no se escribe nada.

**Si el almacén no responde,** la carga falla antes de crear la marca, y la próxima empieza de cero.

**Límite conocido:** una base de producción creada y todavía sin migrar, vista por un túnel, no se distingue de una local, si se llama `crm` o `crm_*` y tiene los mismos roles. No hace falta que nadie ponga sus credenciales a mano: la imagen de PostgreSQL acepta sin contraseña (`trust`) las conexiones que le llegan desde adentro del contenedor, y con un túnel que termina ahí entran las de desarrollo, que son las que se usan por omisión. Se cierra creando la marca `entorno=produccion` en el despliegue, antes de migrar: este paquete ya la rechaza.

## Con qué usuario ver cada cosa

La contraseña de todos es `crm-desarrollo`. Cada suceso tiene su clave entre corchetes en «Otra información útil».

| Usuario | Qué ve |
| --- | --- |
| `concesionario` | Todo. Registró casi todos los sucesos y casi todo lo de los demás módulos |
| `jefe-via-belgrano` | Belgrano. Presentó, firmó y cerró los `CERRADO-*`, y firmó el informe de `EXPEDIENTE-DESCARRILAMIENTO`. Con la red, confirmó el acta de `RECLAMO-ACTA-CONFIRMADA` y el alta de la concesionaria como operador |
| `responsable-operador` | Lo mismo que `operador`, que es de su empresa. Firmó por el operador el acta de `EXPEDIENTE-OPERADOR`, que es un suceso de la concesionaria |
| `operador` | `OPERADOR-1` y `OPERADOR-2`, de su empresa. Con la red, las solicitudes de acceso, que presentó él, y su convenio |
| `cnrt` | Todo, en solo lectura, salvo el procedimiento de acceso y el convenio modelo: de esos, solo la versión aprobada vigente. Cada consulta queda en la auditoría |
| `subcontratista` | Solo la versión aprobada vigente del procedimiento de acceso y del convenio modelo, que ven todos los usuarios. Para lo demás, ver «Lo que falta» |

| Clave | Qué muestra |
| --- | --- |
| `HR-A-TIEMPO`, `HR-TARDE` | Hecho relevante comunicado en plazo y fuera de plazo (contrato 24.3.1) |
| `HR-CORRIENDO`, `HR-POR-VENCER`, `HR-VENCIDO`, `HR-DESCARTADO` | Los demás estados de ese reloj |
| `ARROLLAMIENTO-PAN` | Arrollamiento en un paso a nivel, comunicado, con el expediente en curso |
| `PAN-RECURRENTE-1` a `-3` | Un paso a nivel con recurrencia |
| `CRUCE-IRREGULAR` | Cruce irregular cerrado con constancia de escribano |
| `CERRADO-1` a `-3` | Expediente completo y presentado (sin documentos), investigación firmada y suceso cerrado |
| `EXPEDIENTE-DESCARRILAMIENTO`, `EXPEDIENTE-OPERADOR` | Expedientes con parte de sus firmas |
| `INVESTIGACION-ABIERTA` | Investigación sin firmar, con una medida vencida |
| `RESERVADOS` | Una víctima y dos testigos (Ley 25.326) |
| `S01` a `S31` | Un suceso cada once o doce días, de todos los tipos |

Los demás módulos se ven con `concesionario`. Lo marcado con «red» solo se carga si la red de su línea está cargada, y hoy no hay cómo cargarla (ver «Lo que falta»):

| Módulo | Qué hay | Con la red |
| --- | --- | --- |
| Bienes | Nada | 66 bienes (`BIEN-<línea>-01` a `-22`), su relevamiento, 9 observaciones con foto, 7 ocupaciones y los reclamos `RECLAMO-SIN-ESTADO`, `-SIN-ACTA`, `-ACTA-SIN-CONFIRMAR` y `-ACTA-CONFIRMADA` |
| Ambiente | `SGAS-PRESENTADO`, `SGAS-SIN-PRESENTAR`, `PEDIDO-RESPONDIDO`, `PEDIDO-EN-CURSO` y `PEDIDO-VENCIDO` | La línea de base de Belgrano, presentada, y `PASIVO-PREEXISTENTE`, comunicado a la AC |
| Acceso | El procedimiento y el convenio modelo, con versiones en borrador, presentada, aprobada, observada, rechazada y reemplazada | 4 operadores, `SOLICITUD-RECIBIDA`, `-RECHAZADA`, `-APROBADA` y `-CON-CONVENIO` |
| Peaje | El peaje máximo de adjudicación de cada línea, una actualización anual, una suba OO y una recomposición | El incremento de un tramo y el del ramal C-14 |
| Tráfico | La decisión de Belgrano comunicada, la de San Martín sin comunicar y la de Urquiza sin tomar | |
| STC | El simulador en las tres líneas. Nunca un sistema real | |

`PASIVO-PREEXISTENTE` necesita además que la toma de posesión haya pasado: un pasivo se detecta después de ella (contrato 19.5.1). Se prueba con `CONCESION_TOMA_DE_POSESION`, al cargar y en `pnpm dev`, al menos 10 días antes de la fecha de referencia de la base. Una base ya cargada conserva su referencia: aunque la toma de posesión pase, hay que empezar con una base nueva.

## Nadie es real

- **Nombres:** de una lista inventada (`src/ficticios.ts`), con apellidos como «Ficticia» o «Inventado».
- **Documento:** un CUIL con el dígito verificador mal a propósito y la palabra «FICTICIO». Un test comprueba que ninguno valida. No se cargan DNI: no tienen dígito verificador, y de ningún número se puede asegurar que no sea de alguien.
- **Teléfonos:** característica 000, que no existe.
- **Correos:** siempre `example.org`.
- **Legajos, patentes, vagones y boletines:** empiezan con `PRUEBA-`.
- **CUIT:** ninguna de las rutas que se usan lo pide, así que no hay ninguno.
- **Fotos:** un PNG de franjas grises, con «DATO DE PRUEBA» en los metadatos. No son de ningún lugar.
- **Textos libres y PDF:** empiezan con «DATO DE PRUEBA». En el nombre de una persona no va, porque el sistema busca ese nombre dentro de las comunicaciones para no filtrarlo.
- **Lugares:** los ramales y las progresivas salen de `docs/fuentes/hallazgos` (la cita está en `src/ubicaciones.ts`). Los ramales `prueba-…` son inventados: las fuentes dan las progresivas de San Martín por división, sin el código del ramal.

## Lo que falta

Los módulos o el realm todavía no lo permiten. Hay criterios **sin cumplir**. De T1-375, tres: la red y el expediente firmado, que cierra T1-380, y los sucesos «en investigación». De T1-376, todo lo que depende de la red en una carga de verdad, el informe conjunto cerrado con el inventario inicial y su acta, y la licencia del simulador. No se esquivó ninguna regla: se cargó lo más cercano.

- **La red (tramos, estaciones, pasos a nivel y obras de arte).** `@crm/red-ferroviaria/http` solo tiene lecturas, y `crm_app` solo puede leer el esquema `red`. Por eso las pantallas de la red están vacías y todos los sucesos figuran fuera de la concesión. Necesita rutas de escritura en `modulos/red-ferroviaria` (T1-379) y los permisos en `plataforma/red` (T1-378).
- **Un expediente completo con todas sus firmas.** Los que están completos (`CERRADO-*`) son de accidentes que no exigen documentos: no llevan ninguno, y lo único firmado es la investigación. En el realm faltan usuarios con los cargos `jefe_up`, `jefe_transporte`, `jefe_mecanica`, `referente_so` y `responsable_concesionario` (T1-377).
- **Todo lo que se ubica en la red, de los demás módulos** (T1-376). Bienes, línea de base, pasivos, operadores, solicitudes, convenios e incrementos por tramo piden una línea, un ramal o un tramo cargados. La carga ya los incluye, y un test los prueba con una red sembrada. Aparecen al repetirla cuando la red esté (T1-380).
- **El informe conjunto cerrado, el inventario inicial y su acta.** El informe lo cierra el rol `datos_reservados`, que ningún usuario del realm tiene (T1-377); el inventario inicial necesita ese informe, y el acta, el inventario. Sin él, todos los reclamos figuran sin línea de base.
- **La licencia del STC.** El módulo solo la admite en un sistema real (contrato 7.7.2) y rechaza ponérsela al simulador.
- **La adenda de un convenio.** Hace falta un convenio modelo aprobado después de la firma, y la firma es del día de la carga.
- **Leer los datos reservados.** Se cargan, pero ningún usuario del realm tiene el rol `datos_reservados`.
- **El subcontratista.** El realm le da el ramal `C3`, y los ramales de los módulos van en minúscula (`c3`).
- **Sucesos «en investigación».** El estado está en el catálogo de sucesos, pero ninguna ruta lo asigna.
- **Sucesos viejos comunicados a tiempo.** Una comunicación declarada después cuenta a la hora en que se registra, así que los de meses atrás quedan fuera de plazo.
- **Cerrados fuera de Belgrano.** Quien cierra tiene que ser otra persona que quien registró, y solo Belgrano tiene un segundo usuario del concesionario.
