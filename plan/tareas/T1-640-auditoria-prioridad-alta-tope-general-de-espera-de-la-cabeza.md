---
id: T1-640
titulo: Auditoría: prioridad alta: tope general de espera de la cabeza en `auditar()`
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: []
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

**Esta no se integra antes que las dos primeras:** con el tope, pierden algo que antes esperaba. No dependen de esta. Ver «Antes de integrar», abajo.

1. **`modulos/red-ferroviaria`, `cierreDeCruce.ts` (`aplicar`)**: el suscriptor atrapa todo `ErrorDeDominio`, vuelve a su savepoint y lo anota como `baja-rechazada`. Con la auditoría ocupada, la baja del cruce no se hace y el evento queda por hecho, sin reintento.
2. **`apps/api`, `modoDegradado.ts` (`esErrorPermanente`)**: todo `ErrorDeDominio` es permanente. El cambio del modo degradado sale de la cola y queda solo en el log, sin su registro en la auditoría.
3. **`modulos/bienes`, `anexos.ts`: el caso de uso normal que hoy depende de esperar más que el tope.** Audita cada fila desde la primera y retiene la cabeza unos 9 a 16 ms por fila. Con más de 130 a 230 filas, las demás escrituras del sistema reciben 503 mientras dura. No se guarda nada mal, pero hay que reintentar. Se arregla auditando al final. No se sube el tope: con uno más largo la API se queda sin conexiones. El cierre del informe conjunto llegaría a lo mismo con unas 400 ocupaciones.
4. **`apps/worker`, `exportacionCompleta.ts` (`fallar`)**: si pasar el pedido a fallido no consigue la auditoría, solo lo dice el log. En el último intento el pedido puede quedar en curso.
5. **`modulos/bienes`, constatación del reclamo**: su `lock_timeout` de 5 s ya no llega a vencer sobre la cabeza. Responde el mismo 503 `auditoria-ocupada`, a los 2 s, pero **sin `Retry-After` hasta [T1-642](T1-642-api-prioridad-alta-retry-after-desde-el-manejador-comun.md)**, porque su ruta lo pone solo para su propia clase. El comentario de `conElIntentoAuditado` («espera sin tope») queda viejo.

**El intento rechazado que se audita aparte**, probado con la app de `apps/api` y su log, con la cabeza tomada durante todo el pedido (test que no quedó en el repo: es de otro módulo): el acta y la comunicación contestan 503 `auditoria-ocupada` a los 4 s (dos esperas). No se guarda nada, y el log trae «solicitud rechazada» con `falloDeLaAuditoria.codigo: auditoria-ocupada`. El archivo ya subido queda en el almacén sin registro, y el log no dice su clave: conviene sumarla con el punto 5.

**Límite:** quien vuelve a un savepoint propio y confirma guarda lo que escribió antes de él. Hoy solo lo hace `cierreDeCruce.ts`.

### Antes de integrar: dos arreglos en otros módulos

La revisión de esta PR lo reprodujo y se confirmó el 2026-12-30, con la cabeza tomada por otra conexión más de 2 s y el código de los dos módulos tal como está en `desarrollo`:

- **Cierre de cruce, con el suscriptor real:** termina bien, sin eventos ni registros de la baja y con `baja-rechazada` en `mensajes_rechazados`. El mismo evento, entregado otra vez con la cabeza libre, da la baja: el error era transitorio.
- **Modo degradado, con la cola real:** el cambio sale de la cola como error permanente. Con la cabeza ya libre, la evaluación siguiente tampoco lo audita.

**Falta una PR de plan que cree estas dos tareas y las ponga en `depende` de T1-640.** No puede ir en esta: `pr.mjs` frena a una PR de módulo que agrega otras tareas o cambia su `depende`, y `pnpm tareas` falla si `depende` nombra una que no existe. `depende` tampoco frena una PR ya abierta (`pr.mjs` no lo mira): hasta que las dos estén `hecha` en `desarrollo`, esta no recibe el «apta». Los ids libres hoy son T1-644 y T1-645.

| Tarea | Módulo | Cambio | Test, en rojo antes |
| --- | --- | --- | --- |
| La baja por cierre de cruce se reintenta si el sistema no pudo atenderla (REQ-RED-014) | `modulos/red-ferroviaria` | El `catch` de `aplicar` relanza un `ErrorDeDominio` con `estado >= 500` | Un caso de uso que falla con 503 hace fallar al suscriptor, sin nada en `mensajes_rechazados`; entregado otra vez, da la baja una sola vez |
| Un cambio del modo degradado que no se pudo auditar por un error del sistema queda en la cola (REQ-STC-002, REQ-PLA-003) | `apps/api` | `esErrorPermanente` da `false` para un `ErrorDeDominio` con `estado >= 500` | Un 503 deja el cambio en la cola y el intento siguiente lo audita una sola vez; un 4xx sigue siendo permanente |

Los dos cambios se probaron sobre esta rama, sin guardarlos: con la cabeza tomada, el suscriptor falla con `auditoria-ocupada` y da la baja al reintentar, y el cambio del modo degradado queda auditado una vez. Los tests que ya tienen los dos archivos (`cierreDeCruce.test.ts` y `modoDegradado.test.ts`) siguen en verde sin tocarlos. Como van antes que esta, sus tests no pueden esperar al tope: simulan el 503. **Al actualizar esta rama con los dos arreglos, se repiten las dos pruebas con la cabeza tomada de verdad.**

### Verificación

- Los tests nuevos (`plataforma/auditoria/src/tope.test.ts`, 16) se vieron antes en rojo contra el código anterior: 8 fallaban por falta del tope. Los otros 8 cuidan lo que no tiene que cambiar, y se probaron rompiendo el código nuevo: con `lock_timeout` en lugar de `statement_timeout`, sin reponer el valor de quien llama y traduciendo todo 57014, falla al menos uno cada vez.
- Vitest, en verde: enteros `plataforma/auditoria` (242), `plataforma/eventos`, `plataforma/red`, `plataforma/informes`, `apps/api` (406), `apps/worker` (491) y los nueve módulos con sus tests de concurrencia (bienes 1179, sucesos 2533, red ferroviaria 1692). También lint, tipos, límites y trazabilidad. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** Todo lo que se guarda en el sistema queda en una auditoría en cadena, que se escribe de a uno. Antes, cada operación esperaba su turno sin límite, y con diez esperando el sistema no contestaba nada. Ahora espera hasta 2 segundos. Si no le toca, no se guarda nada y se avisa que hay que reintentar.
- **Por qué es sensible:** Vale para toda operación que guarda algo. La auditoría la lee la CNRT (contrato 7.2.9.1) y nada puede quedar guardado sin su registro (REQ-PLA-003).
- **Qué mirar:** Mientras se importa un anexo de bienes de más de unas 200 filas, las demás operaciones que guardan algo pueden recibir ese aviso durante unos segundos. ¿Se acepta hasta que se cambie esa importación? ¿Entraron antes los arreglos de la baja automática de cruces y del registro del modo degradado? Sin ellos esta no se integra: se comprobó que los dos datos se pierden.
- **Si está mal:** Si 2 segundos es poco, se cambia un solo número, siempre por debajo de los 5 que se espera una conexión. Sin los dos arreglos, un cruce cerrado podría seguir figurando abierto, o un cambio del modo degradado quedar fuera de la auditoría; el dato queda en los mensajes rechazados o en el log y se carga a mano.
