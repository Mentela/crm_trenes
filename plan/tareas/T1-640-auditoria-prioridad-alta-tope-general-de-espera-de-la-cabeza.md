---
id: T1-640
titulo: Auditoría: prioridad alta: tope general de espera de la cabeza en `auditar()`
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-645, T1-646]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Toda escritura auditada espera la cabeza de la cadena sin límite y con su conexión tomada (`plataforma/auditoria/src/auditar.ts:31-49`). La API tiene diez conexiones (`apps/api/src/arranque.ts:191`): con diez esperando, no contesta nada. Hace falta un tope.

## Criterio de aceptación

- `auditar()` espera la cabeza con un tope. Al vencer, la operación entera se revierte y falla con un `ErrorDeDominio` 503 `auditoria-ocupada`, que lleva en `reintentarEnSegundos` los segundos a esperar, como el de bienes. **Nunca se guarda algo sin auditar** (tests: con la cabeza tomada, ni la escritura del módulo, ni su evento, ni el registro quedan en la base, también si quien llama atrapa el error).
- Usa `statement_timeout` sobre `tomar_cabeza()` y no `lock_timeout`, que se aplica a cada candado y no a la suma (test con dos transacciones encadenadas sobre la cabeza: contesta sin pasarse del tope).
- El `statement_timeout` no queda puesto en el resto de la transacción: vuelve al valor que tenía, también si quien llama había puesto uno (tests). Un tope más corto del que llama se respeta.
- **Diez escrituras esperando no dejan a la API sin conexiones:** con la cabeza tomada, una lectura contesta en cuanto vence el tope, que es menor que los 5 s que se espera una conexión (test).
- Un trabajo del worker que recibe este error falla y se reintenta con las reglas de su cola; no se da por hecho (test con un suscriptor).
- El valor del tope está en un solo lugar, con su motivo y con lo que tardan hoy las transacciones más largas que auditan (el acta, el inventario inicial y las exportaciones): no puede hacer que fallen en uso normal.
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), lo medido con los dos topes; ADR 0001
- `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts:229-260` (`AuditoriaOcupada`, `auditarConTope`) y `cierreManual.ts:44-54` (guarda y repone el valor anterior): antecedentes

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final», tema 6 (Auditoría encadenada y anclas).
- Decidida por la sesión de revisión, por delegación, 2026-12-30 (`plan/decisiones.md`). **Va antes de producción.** [T2-95](T2-95-auditoria-leer-las-consultas-de-varios-modulos.md) tiene su propio plazo para las consultas y no la reemplaza.
- **El encabezado `Retry-After` no se pone acá:** hoy lo pone cada ruta. Para las demás lo hace [T1-642](T1-642-api-prioridad-alta-retry-after-desde-el-manejador-comun.md), que espera a esta.
- **El vencimiento da `57014` y no `55P03`.** Bienes traduce solo `55P03` (`esCandadoVencido`): sigue con su `lock_timeout`, que es otro. Si algo suyo cambia de respuesta, se dice y va en otra tarea.
- **Un intento rechazado que se audita aparte** (`constatacionDelReclamo.ts`, `conElIntentoAuditado`) hoy espera sin tope a propósito. Con este cambio puede quedar sin registro: hay que probar que contesta 503 y que lo dice el log.

### Lo hecho (2026-12-30)

- **El tope son 2 s** (`ESPERA_DE_LA_CABEZA_MS`, en `plataforma/auditoria/src/auditar.ts`, el único lugar). Es menos de la mitad de los 5 s que la API espera una conexión: aunque una segunda tanda de diez escrituras tome las conexiones que soltó la primera, quien esperaba desde antes consigue la suya. Con 3 s ya no.
- `AuditoriaOcupada` (503 `auditoria-ocupada`, `reintentarEnSegundos`) sale de `@crm/auditoria`. El valor de `statement_timeout` de quien llama vuelve en la misma sentencia que toma la cabeza: son tres idas y vueltas, como antes, y una menos con la cabeza tomada.
- **57014 no se traduce siempre:** tiene que venir de la sentencia que toma la cabeza, haber pasado el tope y no ser una cancelación pedida por otro. Un `pg_cancel_backend`, un corte del `INSERT` y el 55P03 de quien llama salen como los da la base (tests).
- `anclarCabeza()` toma la cabeza con su propia consulta y sigue esperando sin tope: corre de a una en el worker y no es `auditar()`.
- Sin ADR: el tope, su mecanismo y la respuesta los fijó la decisión que creó esta tarea. Ningún assert existente cambió. El paquete suma `@crm/eventos` y `pg-boss` como dependencias de desarrollo, para el test del suscriptor (como `plataforma/informes`).

### Lo medido

Tiempo con la cabeza tomada, instrumentando `pg` en los datos de prueba (6000 transacciones que auditan) y en los tests de bienes, API y worker; base local y máquina cargada (10 a 14 de carga en 4 núcleos).

| Transacción | Tiempo |
| --- | --- |
| Todas (6000) | mitad 13 ms; 95 %, 43 ms; 99 %, 106 ms; máxima 911 ms (alta de un tramo, 23 registros) |
| Cargar el acta; adjuntar y confirmar la constatación de un reclamo | 35 ms; 76 y 105 ms |
| Congelar el inventario inicial | 69 ms con 700 bienes; la más lenta, 162 ms |
| Congelar el inventario de la red; importar pasos a nivel, con 1500 | 9 ms; 46 ms |
| Pasos de una exportación (iniciar, cargar, entregar, fallar) | mitad 10 a 17 ms; la más lenta 131 ms. Generar y subir el archivo es fuera de la transacción |
| Cerrar el informe conjunto con 100 ocupaciones | 455 a 547 ms (unos 5 ms por ocupación) |
| **Importar un anexo de bienes** | **300 filas, 2,9 a 4,9 s; 700, 6,0 s** (con 1500 lo rechaza el límite de 128 KiB del registro) |

Toman la cabeza temprano y siguen trabajando: de 173 clases de transacción (recurso y acción), 12 auditan más de una vez y 10 hacen tres consultas o más después de auditar. De las 6000, 522 auditan más de una vez y 259 hacen cinco consultas o más después.

### Lo que cambia en otros módulos (cada uno va en su tarea)

**Dos perdían un dato y ya están arreglados** en `desarrollo`: la baja por cierre de cruce y el modo degradado. Ver «Antes de integrar: hecho», abajo. Lo que sigue no se arregló todavía:

1. **Importar un anexo de bienes** ([T1-648](T1-648-bienes-responder-y-auditar-bien-con-la-auditoria-ocupada.md), prioridad alta; `anexos.ts`). Audita cada fila desde la primera y ocupa la auditoría unos 9 a 16 ms por fila. Con más de 130 a 230 filas, las demás escrituras del sistema reciben 503 mientras dura. No se guarda nada mal, pero hay que reintentar. Se arregla auditando al final. No se sube el tope: con uno más largo la API se queda sin conexiones. El cierre del informe conjunto llegaría a lo mismo con unas 400 ocupaciones.
2. **La carga inicial de estaciones** ([T1-647](T1-647-red-ferroviaria-la-auditoria-ocupada-no-pierde-el-rastro-de-un-archivo.md); `cargaInicial.ts`). Pasa lo mismo: audita una por una y admite 500 por pedido. Con 500 ocupa la auditoría unos 7 s; con 100, 1,6 s (una sola corrida, máquina cargada).
3. **Las consultas de la CNRT** también se auditan y, si no se pueden auditar, no se contestan (`apps/api/src/auditoria.ts`). Mientras dura una de esas dos cargas, la CNRT puede recibir el mismo 503. Se resuelve acortando las cargas (T1-647 y T1-648).
4. **El arranque de la API** también audita. Si la auditoría está ocupada prueba cinco veces, unos 14 s en total, y si sigue ocupada no arranca (T1-646, hecha). Reiniciarla durante una carga muy grande puede dejarla sin arrancar.
5. **Un archivo ya subido cuyo intento no se pudo auditar.** En las conformidades de la red (`conformidades.ts`, `auditarIntentoRechazado`) y en la constatación de un reclamo de bienes, el PDF queda en el almacén, sin fila y sin registro, y el log no dice su clave. La red va en T1-647; bienes, en T1-648. En bienes se probó con la app de `apps/api` y la auditoría tomada durante todo el pedido (test que no quedó en el repo): 503 a los 4 s, dos esperas, y el log dice que falló la auditoría.
6. **Alta de una observación con fotos** (T1-648; `observaciones.ts`). Si la auditoría se ocupa después de registrar la observación, contesta 409 `fotos-sin-completar` en lugar de 503, sin decir cuánto esperar.
7. **La lectura de los PDF de bienes** (T1-648; `lecturaDeLosPdf.ts`, `auditarLoVisto`). Si una verificación vio un PDF alterado y después falló, y tampoco se puede auditar lo que vio, eso queda solo en el log.
8. **Las conciliaciones de fotos y de PDF del acta** (T1-648; `conciliacionDeFotos.ts` y `conciliacionDePdfsDelActa.ts`). No reconocen este error como pasajero: la foto o el PDF sigue pendiente para la próxima corrida, que es lo correcto, pero la corrida termina como fallida, con una alarma falsa.
9. **La constatación del reclamo de bienes** esperaba hasta 5 s con su propio `lock_timeout`. Ahora contesta el mismo 503 a los 2 s, **sin `Retry-After` hasta [T1-642](T1-642-api-prioridad-alta-retry-after-desde-el-manejador-comun.md)**, porque su ruta lo pone solo para su propia clase. La descripción pública de la API (`esquemasDeLineaDeBase.ts`) todavía promete 5 s y ese encabezado. El comentario de `conElIntentoAuditado` («espera sin tope») quedó viejo: lo corrige T1-648.
10. **Una exportación completa que falla** ([T1-649](T1-649-worker-un-pedido-de-exportacion-que-falla-no-queda-en-curso.md); `exportacionCompleta.ts`, `fallar`). Si tampoco se puede anotar que falló, solo lo dice el log y el pedido queda «en curso». **Puede pasar en cualquier intento, no solo en el último:** con la cadena rota o el trabajo vencido no hay reintento, y el trabajo se da por terminado desde el primero.
11. **Una evidencia alterada que sucesos detecta** (`exportacion.ts`, `escribirEvidencias`, y `evidencias.ts`, la verificación del expediente). **Reproducido por la revisión de esta PR:** con la auditoría ocupada, exportar el expediente para una autoridad (técnico 8.4.2) o verificarlo (REQ-SUC-010) contesta 503 en lugar de decir que hay una evidencia alterada, y no queda registro ni aviso en el log de cuál es. Antes esperaba y quedaba. Nada alterado se entrega, y al repetir el pedido con la auditoría libre vuelve a detectarse. **Falta la tarea de sucesos.**
12. **Lo mismo que el punto 5, en otros módulos** (leído en el código, sin probar): los pasivos, las remediaciones, los puntos con fotos y las evidencias de ambiente; la comunicación de una decisión de tráfico; el acuse de un envío a la CNRT en sucesos; y los informes en PDF de `plataforma/informes`. Suben el archivo antes de auditar: si contesta 503, queda en el almacén, que no se puede vaciar, sin nada que lo nombre. Ya podía pasar si fallaba la base; con el tope pasa más seguido mientras dura una carga larga. En ambiente, además, el teléfono reintenta solo y cada intento sube otra copia de las fotos. **Faltan las tareas,** una por módulo. El ejemplo a seguir es `registrarActa`, de la red: anota la clave antes de subir.

Se leyó el código de los puntos 5 a 8 y 10, y todos están cargados en esas tareas. T1-647 también tiene cargado `enSuLugar`, de `cargaInicial.ts`: arma un error nuevo, que sigue siendo un 503 pero pierde `reintentarEnSegundos`. Hasta que se haga, esa carga queda sin `Retry-After`, también después de T1-642.

**Límite:** quien vuelve a un savepoint propio y confirma guarda lo que escribió antes de él. Hoy solo lo hace `cierreDeCruce.ts`, y desde T1-645 solo con un rechazo 4xx.

### Antes de integrar: hecho (2026-12-30)

La revisión de esta PR encontró dos datos que se perdían con el tope. Los dos arreglos ya están en `desarrollo` y esta rama los trae:

- [T1-645](T1-645-red-ferroviaria-prioridad-alta-la-baja-por-cierre-de-cruce-se-reintenta.md) (PR #651): la baja por cierre de cruce se reintenta.
- [T1-646](T1-646-api-prioridad-alta-un-cambio-del-modo-degradado-sin-auditar-queda-en-la-cola.md) (PR #652): el cambio del modo degradado queda en la cola, y el arranque y el cierre reintentan.

Sus tests simulan el 503, porque se integraron antes. **Se repitieron las dos pruebas con esta rama, con el tope de verdad, sin simulador y con la auditoría tomada por otra conexión más de 2 s.** Son de otros módulos: se borraron después de correrlas.

**Cierre de cruce**, con el suscriptor real y `crm_worker`: pasaron las dos.

| Prueba | Resultado |
| --- | --- |
| Entrega directa del evento | El primer intento falla a los 2,03 s con `auditoria-ocupada` (503). No queda nada: ni marca de recepción, ni baja, ni evento, ni registro, ni fila en `mensajes_rechazados`. Entregado otra vez con la auditoría libre, da la baja con un evento y un registro. Entregado una tercera vez, no la repite |
| Con la cola real (pg-boss), que reintenta sola | El trabajo pasa a reintento sin dejar nada y termina con un reintento: una baja, un evento, un registro y ningún rechazo. Dos segundos después sigue igual |

**Modo degradado**, con la API armada como en producción y `crm_app`. La evaluación del STC y el reloj los da la prueba:

| Prueba | Resultado |
| --- | --- |
| Un cambio con la auditoría ocupada | El pedido contesta a los 2,01 s. El cambio rige, queda en la cola y el log trae el error real. Con la auditoría libre, el pedido siguiente lo audita una sola vez; ni otra evaluación ni el cierre lo repiten |
| Tres cambios en la cola y un cuarto después | Quedan auditados los cuatro, en orden y una vez cada uno |
| Arranque del proceso real (`servidor.ts`), con la auditoría ocupada hasta el segundo aviso de reintento | No escucha ni deja registro mientras tanto. Al liberarse, escucha con un solo registro |
| Arranque del proceso real, sin liberarla nunca | Avisa cuatro reintentos y, tras el quinto intento, sale con código 1. No escuchó ni auditó |
| Cierre, con la auditoría libre a los 3 s | Reintenta dentro de sus 5 s: el cambio queda auditado una vez, y con dos cambios quedan los dos en orden |
| Cierre, sin liberarla nunca | Hace tres intentos, se rinde a los 5 s y deja la cola completa en el log. Al liberarse después, no aparece ningún registro tardío |

**Los dos simuladores del tope de `apps/api`** (`topeDeLaAuditoria.test-utils.ts` y `topeEnElProceso.test-utils.ts`) ya no hacen falta. Se borran aparte, en [T1-659](T1-659-api-los-tests-del-modo-degradado-usan-el-tope-de-verdad-de-la-auditoria.md), porque son de otro módulo. Mientras tanto no molestan: con el tope de verdad y el simulador puesto, `apps/api` entero pasa (456 tests).

### Verificación

- Los tests nuevos (`plataforma/auditoria/src/tope.test.ts`, 16) se vieron antes en rojo contra el código anterior: 8 fallaban por falta del tope. Los otros 8 cuidan lo que no tiene que cambiar, y se probaron rompiendo el código nuevo: con `lock_timeout` en lugar de `statement_timeout`, sin reponer el valor de quien llama y traduciendo todo 57014, falla al menos uno cada vez.
- **Con `desarrollo` unido (`ace0994a`), Node 24 y dos procesos,** enteros y en verde: `plataforma/auditoria` (242), `plataforma/eventos` (375), `plataforma/informes` (63), `apps/api` (456), `apps/worker` (556), `modulos/red-ferroviaria` (1828) y `modulos/bienes` (1179). `desarrollo` se unió dos veces: auditoría, eventos, informes, bienes y las dos pruebas de arriba se corrieron con la primera (`716e3ddc`), y la segunda no tocó esos paquetes, `cierreDeCruce.ts` ni `modoDegradado.ts`. El código de `plataforma/auditoria` no cambió al unir. También lint, límites y trazabilidad, y los tipos de todo el repo. La corrida completa de `pnpm verificar` queda para el CI.
- La primera corrida de red ferroviaria se cortó porque se reinició la base (conexión rechazada, ningún assert). Repetida entera, pasó.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** Todo lo que se guarda en el sistema queda en una auditoría en cadena, que se escribe de a uno. Antes, cada operación esperaba su turno sin límite, y con diez esperando el sistema no contestaba nada. Ahora espera hasta 2 segundos. Si no le toca, no se guarda nada y se avisa que hay que reintentar.
- **Por qué es sensible:** Vale para toda operación que guarda algo. La auditoría la lee la CNRT (contrato 7.2.9.1) y nada puede quedar guardado sin su registro (REQ-PLA-003).
- **Qué mirar:** Hay dos cargas que ocupan la auditoría varios segundos: importar un anexo de bienes de más de unas 200 filas y la carga inicial de estaciones (unos 7 segundos con 500). Mientras duran, las demás operaciones que guardan algo pueden recibir ese aviso. También las consultas de la CNRT, porque quedan auditadas. Y si justo se reinicia la API, prueba cinco veces, unos 14 segundos, y si la auditoría sigue ocupada no arranca. ¿Se acepta hasta que se acorten esas cargas (T1-647 y T1-648)? Hasta que se hagan T1-647, T1-648 y T1-649, si la auditoría está ocupada: un PDF ya subido puede quedar sin registro; un PDF alterado que se detectó puede quedar solo en el log; las revisiones automáticas de fotos y PDF pueden dar una falsa alarma; una observación con fotos puede contestar un aviso equivocado que lleva a cargarla dos veces; una evidencia alterada de un suceso puede detectarse al exportar o verificar el expediente sin que quede anotado, salvo que se repita el pedido; las fotos y los documentos de ambiente, tráfico y sucesos pueden quedar subidos y sin registro; y una exportación que falló puede seguir figurando «en curso», en cualquier intento y no solo en el último. ¿Alcanza con que esas tareas, y las que faltan de sucesos, ambiente, tráfico e informes, vayan antes de cargar los datos reales?
- **Si está mal:** Si 2 segundos es poco, se cambia un solo número, siempre por debajo de los 5 que se espera una conexión. Los dos datos que se perdían, la baja automática de un cruce y el registro del modo degradado, ya se arreglaron (PR #651 y #652) y se probaron con este tope. Ninguna operación queda guardada a medias. Lo que hoy puede quedar sin registrar está en «Qué mirar»: casi todo deja un aviso en el log, pero el de un archivo ya subido no dice cuál es, y el de una evidencia alterada no dice nada de ella: hay que repetir la verificación del expediente.
