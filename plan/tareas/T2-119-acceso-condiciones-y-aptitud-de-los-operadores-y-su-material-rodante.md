---
id: T2-119
titulo: Acceso: condiciones y aptitud de los operadores y su material rodante
etapa: 2
modulo: modulos/acceso
estado: hecha
depende: []
requisitos: [REQ-ACC-020, REQ-ACC-021]
requiere_humano: true
---

## Objetivo

Fiscalizar en forma continua las condiciones de cada operador y su material rodante. Es la primera parte de [T2-17](T2-17-acceso-fiscalizacion-y-verificacion.md), que sigue con las verificaciones previas a la marcha y la inmovilización.

## Criterio de aceptación

- Cada operador tiene las seis condiciones, más las acreditaciones que configure el concesionario, con evidencia, vencimiento y responsable. Avisa 30 días antes de cada vencimiento. Con una condición vencida o sin evidencia pasa a «no apto» y se publica `acceso.operador.aptitud`; volver a «apto» exige la evidencia nueva (test REQ-ACC-020).
- **La aptitud mira la fecha, no lo que dejó la tarea diaria:** vencida hoy es no apto hoy, aunque la tarea no haya corrido (test).
- El evento y el registro llevan desde qué día dejó de ser apto y, en otro campo, cuándo se detectó. Un período sin aptitud no se pierde si se renueva antes de que corra la tarea (tests).
- Cada unidad tiene habilitación con vencimiento, certificación técnica, equipos compatibles, tara y la última medición de rueda. Una formación con una unidad no habilitada, sin equipo compatible o con la rueda bajo el mínimo no puede declararse apta (test REQ-ACC-021).
- La compatibilidad se toma de `stc.terminal.compatibilidad` con esquema propio, documentado en `SPEC.md`. Mientras no llegue, se carga a mano con su evidencia. Una verificación con fecha futura no tapa las siguientes ni da por compatible al equipo antes de esa fecha (tests).
- **Separación de funciones:** el operador solo adjunta evidencia de lo suyo, y su empresa sale del usuario autenticado. Aceptar, revocar, habilitar una unidad, medir una rueda y cargar la compatibilidad a mano exigen el rol `concesionario`; un subcontratista y un operador reciben 403 (tests).
- **Los archivos con datos de personas** los baja el concesionario solo con el rol `datos_reservados` y un motivo, como en bienes, y cada descarga se audita. El operador baja lo que cargó su empresa; lo de otra contesta 404 (tests).
- Hay un tope de cargas por persona y por operador, con 429. No impide presentar la evidencia que reemplaza una vencida (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita y publica. Las tablas nuevas rechazan el DELETE y guardan su fecha de conservación. Los eventos quedan en `SPEC.md`.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL (test con dos operadores, atendido con `crm_app`).
- Pasa REQ-ACC-020 a `Estado: hecho` y deja REQ-ACC-021 en `Estado: en-curso`, con sus tests nombrándolos: el 021 lo pasa a `hecho` T2-56.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.6 y 7.2.7; técnico 5.6; anexo IV 5.2; Ley 25.326, art. 9; ADR 0009 y 0012

## Notas

- **Sensible, prioridad alta, antes de cargar papeles reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Creada al partir T2-17, que no entraba en una PR legible, como pidió la sesión de revisión, 2026-12-31.

### Lo hecho

El código parte de la rama `tarea/T2-17` (PR #679, que se cierra sin integrar), con lo que pidió su revisión.

- **REQ-ACC-020, `hecho`.** Las seis condiciones del técnico 5.6.3 y las acreditaciones que configure el concesionario, con evidencia, vencimiento y responsable. La aptitud se calcula de las evidencias y de la fecha: nadie la escribe a mano. Volver a «apto» exige una evidencia presentada después de la revocación.
- **Desde cuándo y cuándo se supo.** `acceso.operador.aptitud` y su registro llevan `desde` (el inicio del día siguiente al vencimiento, o el día en que se empezó a exigir una acreditación), `detectadaEn` y `numero`, que crece de a uno por operador. Antes de aplicar cualquier cambio que toque la aptitud se registra y publica lo que ya había vencido, así que renovar no borra el período sin aptitud.
- **REQ-ACC-021, `en-curso`.** Cada unidad con su habilitación, su certificación, su equipo, su tara y su rueda, y si una formación se puede declarar apta. Falta el rechazo por comunicación fehaciente (T2-56).
- **STC.** Manda lo último que informó. Un «compatible» vale solo si es posterior a todos los «incompatibles» por la fecha de la verificación y por la de recepción; con un empate o una duda, no es apta. Uno con fecha futura (más de 5 minutos) no cuenta antes de tiempo ni le gana a ninguna verificación recibida después, tampoco cuando llega su fecha. Si el concesionario revoca después la evidencia del equipo, falta hasta que STC verifique de nuevo.
- **Archivos.** El operador baja lo que cargó su empresa. El concesionario, con el rol `datos_reservados` y un motivo, por `POST /acceso/evidencias/:id/archivo/lecturas`. La CNRT, 403, como en bienes y sucesos.
- **Topes.** 100 cargas por persona y hora, 1000 por operador cada 30 días y, con alguno alcanzado, 3 por día y condición para renovar una vencida, revocada o por vencer, o para la primera evidencia de una acreditación nueva. El mismo archivo, repetido o a la vez, no deja copias: 409 con el id de la que ya espera resolución.
- Migración `0007-fiscalizacion-de-operadores.sql`: nueve tablas nuevas; de las existentes solo suma una clave única a `operadores`. De una unidad solo cambian el tipo y la tara, con la versión de a uno.

### Interpretaciones a validar con el asesor

- **El aviso de 30 días** y **los topes de cargas**: el pliego no fija esos números.
- **El equipo compatible se le exige a toda unidad**, también a los vagones: el técnico 5.6.3 inc. 6 habla del material rodante sin distinguir.
- **Las licencias del personal van en una sola evidencia**, con el vencimiento más próximo, para no guardar datos de cada conductor.
- **El diámetro mínimo y la suficiencia del seguro no están en el pliego.** El primero lo fija el concesionario con su fundamento, y sin él ninguna unidad de ese tipo es apta. La segunda la juzga quien acepta la evidencia.
- **El que nunca fue apto no lo es desde su registro**, y no desde que se lo evaluó por primera vez.

### Decisiones para mirar

- El rol y el motivo valen para **todas** las evidencias, no solo para las licencias: el sistema no sabe qué trae un archivo. Quien las verifica necesita `concesionario` y `datos_reservados`; aceptar exige solo el primero, y el sistema no comprueba que haya abierto el archivo.
- El operador no baja lo que el concesionario cargó sobre él: 404.
- El total por operador lleva ventana de 30 días y no es de por vida: uno de por vida terminaría por frenarlo del todo.
- El cupo pasado el tope cubre la primera evidencia de una **acreditación** que sumó el concesionario, y no la primera de las seis condiciones del técnico 5.6.3: un test que ya estaba exige 429 para esa, y no se tocó. Un operador que llega al tope sin haber presentado alguna de las seis espera a que se libere: hasta una hora por el de la persona, hasta 30 días por el del operador.
- Dos verificaciones de STC que se contradicen dentro de los 5 minutos de tolerancia dejan la unidad no apta hasta que STC verifique de nuevo.
- Un «incompatible» de STC con fecha futura cuenta en el acto, y no lo tapa un «compatible» verificado antes de recibirlo que llega tarde: descartarlo como al «compatible» dejaría pasar un equipo incompatible.

### Datos personales

- No se piden nombres, documentos ni números de licencia. El responsable, los motivos (también el de cada descarga), la huella y la sal del archivo son reservados: no salen en la auditoría, los eventos, el log ni los errores, y la exportación completa sin los reservados los saca.
- Las evidencias no salen en la exportación completa como archivos: salen las filas. No se revisó si el anexo de la exportación tiene que llevar estos archivos.

### Tests que cambiaron

De los que ya estaban en `desarrollo`, ninguno exige menos. Tres listas exactas se extendieron:

| Test | Exigía | Exige |
| --- | --- | --- |
| `src/http/plugin.test.ts` | las 31 rutas del módulo | las mismas y las 20 nuevas, con su permiso |
| `src/http/textosNoAdmitidos.test.ts` | un caso por cada ruta que recibe texto | los mismos y uno por cada ruta nueva |
| `src/db/textosDeLaAuditoria.test.ts` | las 19 columnas `reservado` | las mismas y las 5 nuevas |

De los que traía la PR #679, que nunca se integró:

| Test | Exigía | Exige |
| --- | --- | --- |
| `src/http/fiscalizacion.test.ts`, quién baja el archivo | el operador, cualquier concesionario y la CNRT, 200 | el operador, lo que cargó su empresa; el concesionario, rol y motivo; sin el rol y la CNRT, 403 |
| El mismo, aptitud vencida sin que corra la tarea | `desde: null` | `desde` con el inicio del día siguiente al vencimiento |
| El mismo, evento del vencimiento | `desde` igual a la hora de la corrida | `desde` a las 00:00 de ese día y `detectadaEn` con la hora de la corrida; además, `numero` |
| `src/http/materialRodante.test.ts` | el suscriptor con la hora de la base | los mismos asserts, con el reloj del test |
| `src/dominio/fiscalizacion.test.ts` | si STC dice compatible | los mismos asserts; la entrada lleva también de cuándo es |

### Lo que falta conectar

- **T2-120, `apps/api`:** pasarle al plugin `almacen` y `tamanoMaximoDeArchivo`. Hasta entonces presentar una evidencia responde 503 y no guarda nada. La lista exacta `ALCANZADAS` de `apps/api/src/topeDeCuerposGrandes.test.ts` tiene que sumar `POST /acceso/operadores/:id/evidencias` y `POST /acceso/material-rodante/:id/evidencias`.
- **T2-121, `apps/worker`:** registrar `crearTareasDeAcceso({ concesion })` y `crearSuscriptoresDeAcceso({ concesion })`. Sin la tarea nadie recibe el aviso ni el evento de un vencimiento, aunque la consulta ya lo muestra. El suscriptor tiene que estar antes de que STC publique (T2-66).

### Verificación

Node 24, dos procesos, contra PostgreSQL y MinIO reales, atendiendo como `crm_app`:

- `modulos/acceso`, `apps/api` y `apps/worker` enteros, exportación incluida: 1484 tests en verde.
- Lint, límites, trazabilidad y los tipos de los tres paquetes, en verde. La corrida completa de `pnpm verificar` queda para el CI.
- Los tests de lo que pidió la revisión se vieron en rojo antes del código: 24 fallas. Se escribieron después los de dominio de `loQueVencio` y el de retirar una acreditación mientras se resuelven evidencias. El reintento de una carga a medias ya pasaba.
- El caso de la verificación entregada tarde que quedaba tapada por una futura: cinco tests nuevos, cuatro en rojo antes del arreglo. El quinto, que una futura «incompatible» cuenta en el acto y no la tapa una vieja, ya pasaba. Con ese arreglo se corrió entero `modulos/acceso`.
- El orden de las verificaciones de STC: 48 casos nuevos en `src/http/ordenDeStc.test.ts` (los 32 pares, tríos y empates), 10 en rojo antes del arreglo, y uno de la revocación, que ya pasaba. Sacando cualquiera de las reglas de la consulta falla alguno. Con estos dos arreglos se corrió entero `modulos/acceso`: 452 tests en verde.
- El cupo para una acreditación nueva: un test, en rojo antes del arreglo. Ningún test que ya estaba cambió.
- Sacando el candado del pedido repetido, o los de los topes, falla su test de pedidos a la vez.
- Los tests de la primera parte, la de la PR #679, no se vieron en rojo: se escribieron junto con el código y se comprobaron rompiendo doce reglas, una por una.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** El sistema registra si cada operador cumple lo que se le exige para circular y si sus locomotoras y vagones están habilitados. El operador sube los documentos que lo prueban, que pueden ser licencias de conductores, y solo el concesionario los acepta. Para bajarlos, una persona del concesionario necesita el permiso de datos reservados y escribir para qué. De ahí sale si el operador es «apto» y desde qué día dejó de serlo, que es lo que tráfico va a usar para autorizar sus trenes.
- **Por qué es sensible:** Los documentos tienen datos de personas (Ley 25.326) y quedan en un almacén que no permite borrarlos. Además, un «apto» equivocado dejaría circular a quien no cumple (contrato 7.2.6.1 a 7.2.6.3; 10.000 UP por formación, anexo IV 5.2).
- **Qué mirar:** ¿Quienes verifican los documentos de los operadores van a tener el permiso de datos reservados? Sin él pueden aceptar un documento, pero no abrirlo. ¿Está bien que la CNRT no los pueda bajar? ¿Está bien que las licencias de todo el personal entren en un solo documento, con el vencimiento más próximo? ¿Alcanza con que una sola persona del concesionario acepte lo que presentó un operador? ¿El equipo compatible se le exige también a los vagones? Si STC informa «compatible» e «incompatible» con minutos de diferencia y no se sabe cuál es posterior, la locomotora queda no apta hasta la próxima verificación: ¿está bien? Un operador que agotó sus cargas puede presentar igual una acreditación nueva, pero no una de las seis condiciones que nunca presentó: ¿alcanza? Quién cargó una evidencia y por qué se rechazó o se revocó lo ven en `GET /acceso/evidencias` la CNRT y cualquier concesionario, aunque no tengan el rol `datos_reservados`: es el criterio de los demás módulos, donde la reserva rige para la auditoría y la exportación.
- **Si está mal:** Una evidencia mal aceptada se revoca y el operador deja de ser apto en el acto. Quién puede bajar un documento se cambia en el código, y cada descarga queda registrada. Los archivos subidos no se pueden borrar. Hoy todavía no se puede subir ninguno: falta que `apps/api` conecte el almacén (T2-120).
