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

Repetir la carga no duplica nada, y una carga cortada se completa. Cada suceso se reconoce por la clave de «Otra información útil» o, si alguien la editó, por quién lo registró y la hora en que se lo conoció. Solo si se editaron las dos cosas se vuelve a registrar. Los registros de los demás módulos se reconocen por su clave o, los que son únicos por línea, por la línea. Si alguien edita todos los textos que llevan la clave, un pedido se vuelve a cargar. Lo que cargó una persona no se toca: donde ya hay versiones del SGAS o del acceso, registros de la línea de base o valores del peaje que no son de esta carga, no se agregan los de prueba. Tampoco se completa la red de una línea que cargó una persona, ni se cierra el informe conjunto si Belgrano tiene algo de ella. Si la carga se cortó y una persona cambió un registro antes de que se comunicara a la AC, a la CNRT o al concedente, no se comunica por ella. Lo mismo vale para el plan de respuesta, el seguimiento de los sucesos y la gestión ambiental: a un suceso que ella cambió, normalizó o cerró no se le agrega nada, a una línea con un plan suyo no se le agregan versiones ni cambios significativos, y no se firma ni se completa una planilla, no se cierra una acción, un retiro o una remediación, ni se contesta un reclamo si algo no quedó como lo dejó la carga. No se nota si lo único que cambió en un suceso es el conductor o el jefe de tren, que son reservados, o lo que se le agregó alrededor: testigos, evidencias, expediente, investigación, medidas, el descarte del hecho relevante o el boletín de la normalización. Los pasos propios de un suceso que quedó a medias (informarlo, normalizarlo, comunicarlo, investigarlo y cerrarlo) se completan aunque una persona le haya cambiado algún dato. Al final, el comando dice qué quedó sin cargar y por qué; repetirlo lo completa cuando se pueda. La base recuerda su semilla y su referencia: para cambiarlas, o para volver a tener relojes corriendo, hay que empezar de nuevo.

La carga le da a `crm_app` permiso para leer la marca (`USAGE` del esquema `datos_de_prueba` y `SELECT` de la tabla), no para cambiarla ni borrarla. Una base cargada antes de que existiera ese permiso lo recibe al repetir la carga con la misma semilla. Si la marca es de otro dueño, la carga no lo puede dar: al terminar lo avisa, dice quién lo tiene que dar y con qué sentencias.

**Una base cargada antes de que la carga incluyera la red** la suma al repetir la carga con la misma semilla, y con ella todo lo que la necesita. Lo que no cambia son los sucesos que ya tenía: cada uno guardó, al registrarse, que pasó fuera de la concesión. Para verlos adentro hace falta una base nueva.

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
| `jefe-via-belgrano` | Belgrano. Presentó, firmó y cerró los `CERRADO-*`, y firmó, como Vía y Obras, el informe de `EXPEDIENTE-DESCARRILAMIENTO`. Confirmó el pedido de congelar el inventario inicial, el acta de `RECLAMO-ACTA-CONFIRMADA` y el alta de la concesionaria como operador. Verificó la acción correctiva de `INSPECCION-CORREGIDA` y cerró `RETIRO-DISPUESTO` y `PASIVO-REMEDIADO` |
| `jefe-transporte-belgrano`, `jefe-mecanica-belgrano`, `jefe-up-belgrano` | Belgrano. Firmaron `EXPEDIENTE-DESCARRILAMIENTO`. El Jefe de UP firmó también la planilla de costos del daño de `S16` |
| `lector-datos-reservados` | Todo, y las personas de `RESERVADOS`. Cerró el informe conjunto de Belgrano |
| `responsable-operador` | Lo mismo que `operador`, que es de su empresa. Firmó por el operador el acta de `EXPEDIENTE-OPERADOR`, que es un suceso de la concesionaria |
| `operador` | `OPERADOR-1` y `OPERADOR-2`, de su empresa. Las solicitudes de acceso, que presentó él, y su convenio |
| `cnrt` | Todo, en solo lectura, salvo el procedimiento de acceso y el convenio modelo: de esos, solo la versión aprobada vigente. Cada consulta queda en la auditoría |
| `subcontratista` | Solo el ramal `c3` de Belgrano, que mantiene su empresa (`via-norte`): sus tramos, el suceso `RAMAL-C3` y los demás sucesos y bienes que hayan caído ahí. También la versión aprobada vigente del procedimiento de acceso y del convenio modelo. Para verlo entrando por Keycloak hace falta que el realm le dé `c3` y no `C3` (T1-404, PR #440): hasta que se integre, no ve nada de la red ni de los sucesos |

| Clave | Qué muestra |
| --- | --- |
| `HR-A-TIEMPO`, `HR-TARDE` | Hecho relevante comunicado en plazo y fuera de plazo (contrato 24.3.1) |
| `HR-CORRIENDO`, `HR-POR-VENCER`, `HR-VENCIDO`, `HR-DESCARTADO` | Los demás estados de ese reloj |
| `ARROLLAMIENTO-PAN` | Arrollamiento en un paso a nivel, comunicado, con el expediente en curso |
| `PAN-RECURRENTE-1` a `-3` | Un paso a nivel con recurrencia |
| `CRUCE-IRREGULAR` | Cruce irregular cerrado con constancia de escribano |
| `CERRADO-1` a `-3` | Expediente completo y presentado (sin documentos), investigación firmada y suceso cerrado |
| `EXPEDIENTE-DESCARRILAMIENTO` | Expediente completo: un informe con cuatro firmas y una planilla con la suya, de cuatro personas distintas de quien registró. Queda sin presentar |
| `EXPEDIENTE-OPERADOR` | Expediente incompleto: al acta conjunta le falta la firma del concesionario |
| `RAMAL-C3` | Un descarrilamiento en el tramo que mantiene el subcontratista |
| `INVESTIGACION-ABIERTA` | Investigación sin firmar, con una medida vencida |
| `RESERVADOS` | Una víctima y dos testigos (Ley 25.326) |
| `S01` a `S31` | Un suceso cada once o doce días, de todos los tipos |

Los demás módulos se ven con `concesionario`:

| Módulo | Qué hay |
| --- | --- |
| Red ferroviaria | Las tres líneas, con 15 ramales y sus tramos, estaciones, pasos a nivel, obras de arte y eje. El tramo del C14 circula a la demanda, el del C3 lo mantiene `via-norte`, y Garupá – Posadas queda fuera de la concesión |
| Bienes | 66 bienes (`BIEN-<línea>-01` a `-22`), su relevamiento, 9 observaciones con foto y 7 ocupaciones. En Belgrano, el informe conjunto cerrado, el inventario inicial congelado, con su acta y comunicado, y los reclamos `RECLAMO-SIN-ESTADO`, `-SIN-ACTA`, `-ACTA-SIN-CONFIRMAR` y `-ACTA-CONFIRMADA` |
| Ambiente | `SGAS-PRESENTADO`, `SGAS-SIN-PRESENTAR`, `PEDIDO-RESPONDIDO`, `PEDIDO-EN-CURSO` y `PEDIDO-VENCIDO`; la línea de base de Belgrano, presentada, y `PASIVO-PREEXISTENTE`, comunicado a la AC |
| Acceso | El procedimiento y el convenio modelo, con versiones en borrador, presentada, aprobada, observada, rechazada y reemplazada; 4 operadores, `SOLICITUD-RECIBIDA`, `-RECHAZADA`, `-APROBADA` y `-CON-CONVENIO` |
| Peaje | El peaje máximo de adjudicación de cada línea, una actualización anual, una suba OO, una recomposición, el incremento de un tramo y el del ramal C-14 |
| Tráfico | La decisión de Belgrano comunicada, la de San Martín sin comunicar y la de Urquiza sin tomar |
| STC | El simulador en las tres líneas. Nunca un sistema real |
| Plan de respuesta | `PLAN-VIGENTE` de Belgrano, coordinado y comunicado, y su revisión `PLAN-REVISADO`; `PLAN-SIN-COMUNICAR` de San Martín; Urquiza, sin plan y con `CAMBIO-PENDIENTE`. `SIMULACRO`, con una acción cumplida y otra pendiente; cuatro personas en el padrón, dos con `CAPACITACION`; 8 contactos y 5 recursos de auxilio |
| Seguimiento de sucesos | Avisos de `HR-A-TIEMPO` y `HR-TARDE`, dos con el texto validado antes. Pedidos de informe al agente: contestado (`EXPEDIENTE-DESCARRILAMIENTO`), vencido (`INVESTIGACION-ABIERTA`) y corriendo (`HR-A-TIEMPO`). Daños de terceros en `S16`, con la planilla firmada y la obra terminada, y en `S08`, sin firmar. Convenios de pasajeros en `S11` y `S27`, con `DEMANDA-AVISADA`, `DEMANDA-EN-CURSO` y `RECLAMO-VENCIDO` |
| Gestión ambiental | `LICENCIA-VIGENTE`, `-POR-VENCER` y `-VENCIDA`; `INSPECCION-CONFORME`, `-CORREGIDA` y `-CON-DESVIO`, con sus desvíos y acciones; `RETIRO-ABIERTO` y `RETIRO-DISPUESTO`; `REUNION-VECINAL`, `CONVENIO-MUNICIPAL` y `PERMISO-DE-PASO`; `COMUNIDAD-RESPONDIDO` y `COMUNIDAD-VENCIDO` |

Los plazos se cuentan desde la fecha de referencia. Lo que se ve corriendo o por vencer (el pedido de informe de `HR-A-TIEMPO`, `DEMANDA-EN-CURSO`, `LICENCIA-POR-VENCER`) se vence con el paso de los días, como los relojes de los sucesos.

El Acta de TdP de la red no se registra: una persona la registra y otra la confirma por la API (T1-421). Por eso la carga inicial de la red sigue abierta. Si la de Belgrano ya se registró o se confirmó antes de que la carga congele los bienes, la carga no cierra el informe conjunto ni congela el inventario inicial con su acta inventada: lo dice al final y sigue con lo demás (T1-457). Un acta descartada no la frena. Eso vale si la red ya estaba cargada entera: si la carga se cortó con la red a medias y después alguien confirmó el acta, la carga inicial de esa línea ya quedó cerrada, y cada repetición se corta con un 409. En ese caso hay que empezar con una base nueva. Si después una persona congela ese inventario, repetir la carga no le sube un acta ni lo comunica, aunque lo haya hecho con los mismos usuarios que usa la carga.

El inventario inicial de Belgrano lo pide congelar `concesionario` y lo confirma `jefe-via-belgrano` (T1-477). Si la carga se corta entre los dos pasos, al repetirla retoma el pedido que dejó abierto. Un pedido que no es ese (lo hizo otro usuario, lleva otra fecha u otra referencia del acta, o alguien lo rechazó o lo retiró) no lo toca: no lo confirma, no lo rechaza, no congela, lo dice al final y sigue con lo demás. Si quedó abierto el pedido de la carga y mientras tanto una persona cargó bienes o el acta de la red, tampoco lo confirma: hay que rechazarlo o retirarlo a mano para pedir otro.

`PASIVO-PREEXISTENTE` necesita además que la toma de posesión haya pasado: un pasivo se detecta después de ella (contrato 19.5.1). Se prueba con `CONCESION_TOMA_DE_POSESION`, al cargar y en `pnpm dev`, al menos 10 días antes de la fecha de referencia de la base. Una base ya cargada conserva su referencia: aunque la toma de posesión pase, hay que empezar con una base nueva.

Otras dos cosas esperan lo mismo:

- **Las remediaciones** (`PASIVO-REMEDIADO` y `PASIVO-A-REMEDIAR`): la toma de posesión, al menos 20 días antes de la referencia.
- **Los partes diarios de Belgrano ya emitidos:** la toma de posesión, al menos 2 días antes. Quedan dos: el de la víspera de la referencia, con un envío inventado, y el del día anterior, sin enviar. El destinatario del envío dice que no se mandó a nadie. Solo `concesionario` puede emitir un parte, y es el usuario de la carga: si al repetirla ya hay uno emitido y sin enviar, no lo envía, porque pudo ser de una persona, y lo dice.

## Nadie es real

- **Nombres:** de una lista inventada (`src/ficticios.ts`), con apellidos como «Ficticia» o «Inventado».
- **Documento:** un CUIL con el dígito verificador mal a propósito y la palabra «FICTICIO». Un test comprueba que ninguno valida. No se cargan DNI: no tienen dígito verificador, y de ningún número se puede asegurar que no sea de alguien.
- **Teléfonos:** característica 000, que no existe.
- **Correos:** siempre `example.org`.
- **Legajos, patentes, vagones y boletines:** empiezan con `PRUEBA-`.
- **CUIT:** ninguna de las rutas que se usan lo pide, así que no hay ninguno. La de los legajos ambientales sí, y por eso no se usa (ver «Lo que falta»).
- **Fotos:** un PNG de franjas grises, con «DATO DE PRUEBA» en los metadatos. No son de ningún lugar.
- **Textos libres y PDF:** empiezan con «DATO DE PRUEBA». En el nombre de una persona no va, porque el sistema busca ese nombre dentro de las comunicaciones para no filtrarlo.
- **Lugares:** los ramales, las estaciones y las progresivas salen de `docs/fuentes/hallazgos` (la cita está en `src/ubicaciones.ts` y `src/lugaresDeLaRed.ts`). Es una parte de cada línea. Los ramales `prueba-…` son inventados: las fuentes dan esas progresivas sin el código del ramal. El km de varias estaciones es aproximado y las progresivas del C14 y del CC7 son inventadas: lo dice la fuente de cada estación y, en esos dos ramales, el nombre del tramo.
- **La red:** las líneas, los ramales y los pasos a nivel llevan la marca al final del nombre. Las estaciones no, porque el anexo 2 las busca por su nombre: la llevan en la fuente. Los pasos a nivel «camino inventado» y las obras de arte «obra inventada» no existen. Las coordenadas son las aproximadas de cada localidad, y el eje las une en línea recta: el mapa no sirve para medir, y el control de calibración muestra las diferencias.
- **El acta del inventario inicial:** nadie firmó nada. Los representantes son de la lista inventada, y el PDF dice que no tiene ningún valor.

## Lo que falta

Los módulos o el realm todavía no lo permiten. Hay criterios **sin cumplir**: de T1-375, los sucesos «en investigación»; de T1-376, la licencia del simulador. No se esquivó ninguna regla: se cargó lo más cercano.

- **La ficha de la red no muestra todas las marcas.** No trae las observaciones de las obras de arte ni la fuente de las estaciones, que es donde está el «DATO DE PRUEBA», y presenta el origen de cada tramo como «Anexo I del PBCP» aunque la planilla sea inventada.
- **Las zonas y las jurisdicciones de la red.** No hay ruta para cargarlas (T1-447). En la ficha salen «sin dato».
- **La clase de vía, las velocidades, la carga por eje y la superestructura.** Tienen ruta desde T1-444, pero la carga todavía no las usa: en la ficha y en la tira salen «sin dato».
- **Los legajos ambientales de contratistas.** La ruta exige un CUIT con el dígito verificador bien, y uno así puede ser de alguien.
- **Los incidentes ambientales.** No se cargan por una ruta: los abre el worker con los sucesos que tienen incendio, derrame o daño ambiental (T1-52), y la carga no corre el worker.
- **El registro semestral.** Se arma solo con los semestres posteriores a la toma de posesión. Mientras no pase, queda vacío, y no se emite hasta que termine el primero.
- **La licencia del STC.** El módulo solo la admite en un sistema real (contrato 7.7.2) y rechaza ponérsela al simulador.
- **La adenda de un convenio.** Hace falta un convenio modelo aprobado después de la firma, y la firma es del día de la carga.
- **El subcontratista entrando por Keycloak.** El realm todavía le da el ramal `C3`; lo cambia a `c3` la PR #440 (T1-404).
- **Sucesos «en investigación».** El estado está en el catálogo de sucesos, pero ninguna ruta lo asigna.
- **Sucesos viejos comunicados a tiempo.** Una comunicación declarada después cuenta a la hora en que se registra, así que los de meses atrás quedan fuera de plazo.
- **Cerrados fuera de Belgrano.** Quien cierra tiene que ser otra persona que quien registró, y solo Belgrano tiene un segundo usuario del concesionario.
