---
id: T2-94
titulo: Auditoría: prioridad alta: ADR de la lectura de consultas de varios módulos y de sus campos
etapa: 2
modulo: plataforma/auditoria
estado: hecha
depende: []
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

El informe de accesos de vinculados necesita leer las consultas auditadas de todos los módulos, y hoy un módulo no lee el historial de otro. Además, `auditarConsulta` no guarda la empresa, la línea ni si la consulta se permitió. **Una consulta auditada no se corrige después,** así que se decide antes de que los módulos empiecen a registrarlas.

## Criterio de aceptación

- **ADR `Propuesta`** en `docs/adr/`, con el número siguiente libre: contexto, opciones, decisión propuesta y consecuencias. No decide ni implementa nada.
- Fija los campos de cada consulta de información no publicada: empresa, línea, tipo de dato, período, versión, si estaba publicado y resultado (permitida o rechazada).
- Compara, como mínimo, un puerto de lectura en `plataforma/auditoria` limitado a esas consultas, sin huellas ni parámetros libres (el que prefiere la sesión de revisión), con que cada módulo publique las suyas como evento y con ampliar `historialDelModulo`.
- Dice quién puede leer por ese puerto, con qué rol de base (ADR 0011 y 0018), y qué datos personales salen (Ley 25.326, arts. 4 y 9).
- Trata el costo de la cabeza única de la cadena: cada lectura auditada la bloquea, y estas son lecturas frecuentes.
- La tarea pasa a `bloqueada` con el ADR en `Propuesta`. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.2.10.2; ADR 0011, 0012 y 0018; Ley 25.326, arts. 4 y 9

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md). Se hace en paralelo con esa tarea y antes de T2-92.
- **Bloqueada, 2026-12-30:** espera la decisión del [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), en `Propuesta`. Lo decide la sesión de revisión, por delegación. No cambia código.
- **Decidido por la sesión de revisión, 2026-12-30,** y escrito en el ADR con su motivo. Falta solo cambiar su estado, en una PR de plan aparte:
  - **a) Rechazo sin registro:** el mismo 404, y en el log el id interno, la empresa y el recurso. El informe lleva siempre un texto fijo que lo advierte.
  - **b) Auditoría ocupada:** 503 para un vinculado. Lo publicado se busca primero y los demás lo reciben sin pasar por el tope. El programa en curso nunca se le niega al personal que opera.
  - **c) Datos personales:** lo que leyó cada persona queda en claro en la cadena y en la exportación, con el id interno. Queda para el asesor.
  - **d) Webhooks:** nada no publicado sale a ningún operador.
  - **e) Publicaciones por versión:** cada una lista qué versiones cubre. El registro guarda `version` y `publicacionId`; salen `publicado` y `cambiadoEn`.
  - **f) Ramales:** una entrada por dato con su lista. El informe muestra el dato si comparte al menos uno.
  - **g) Actor:** lo arma la función a partir del usuario.
- **Hecha, 2026-12-30:** la sesión de revisión aceptó el ADR 0025, por delegación, y Lorenzo integra la PR que cambia su estado: `pr.mjs` no deja que una sesión lo haga sola. T2-99 lleva la lista de abajo a cada tarea.
- **El costo de la cabeza** sale de una prueba propia, con base local y máquina compartida. No se volvió a medir. Los valores de 2 s, 3, 1 y 2 conexiones y el ejemplo de volumen son propuestas, no medidas.
- **Agregado al escribirlo, para que la sesión de revisión lo confirme:**
  - Una lectura de algo no publicado da 404 también en tráfico y boletines. T2-20 y T2-81 pedían 403, que confirma que existe; es lo ya decidido para T2-92 en `plan/decisiones.md`.
  - El texto fijo del informe nombra también el programa en curso que no se pudo registrar, no solo los rechazos.
  - En acceso, publicar una versión de los criterios, o que empiece a regir una del procedimiento o del convenio modelo, cuenta como la publicación de esa versión. Sin esto, la vigente quedaría «no publicada» y ningún operador la leería.
  - Un dato de toda la línea lo ve quien tiene alcance de algunos ramales; uno sin línea, solo quien no está restringido por línea, como hoy.
  - Registrar tiene un plazo total de 2 s, en lugar de 1 s para el lugar y 1 s para la cabeza. Los dos topes sueltos no se cumplían con cola ni contaban la espera de conexión.
  - Los criterios reemplazados: la PR de T2-07 los deja leer a cualquiera, y el procedimiento y el convenio modelo reemplazados dan 404. El ADR no lo unifica.
- **Tarea propuesta, sin crear:** un tope general de espera en `auditar()`. Hoy toda escritura auditada espera la cabeza sin límite y con su conexión tomada, así que diez llenan el pool de la API. Toca a todos los módulos.
- **Queda abierto, para T2-93:** acceso publica capacidad y programación, pero las versiones están en tráfico. Cómo las conoce tiene que caber en el ADR 0009, que admite puertos solo para datos maestros, o en eventos. Si no cabe, es otro ADR.
- **Frases que `pr.mjs` tomaba por otra cosa.** Se cambiaron porque el sentido es el mismo:
  - Línea «Estado». Antes: «Decide: la sesión de revisión, por delegación (ADR 0022): no reemplaza a otro ADR ni cambia los controles». Después: «Decide: la sesión de revisión, por delegación (ADR 0022): deja vigentes todos los ADR anteriores y no cambia los controles».
  - Campo `resultado`. Antes: «`permitida` o `rechazada`». Después: «Si se permitió o se rechazó, con los dos valores que fija el criterio de T2-94». Los valores no cambian: son `permitida` y `rechazada`.
- **Para T2-95, el índice:** va sobre una tabla particionada. No se puede crear con `concurrently` en la tabla madre, y el migrador corre cada archivo en una transacción. Creado con la tabla cargada, frena toda escritura auditada mientras dura.

### Si se acepta: qué cambia en cada tarea

Lo hace una PR de plan; esta no toca esas tareas.

- **T2-95.** El criterio de los campos pasa a ser:
  - «`auditarConsultaNoPublicada` recibe el `Usuario` y una conexión sin transacción abierta, arma el actor (`cnrt:<id>` o `usuario:<id>`) y guarda los campos del ADR 0025. `resultado` es `permitida` o `rechazada`; `version` es obligatoria; `ramales` es `null` o una lista no vacía. `auditar()` rechaza la acción `consulta-no-publicada` (tests)».
  - «Toma un lugar, con dos cuentas separadas (entregas: 3 por proceso y 1 por usuario; rechazos: 2 y 1), y tiene un plazo total de 2 s, medido desde la aplicación, para el lugar, la conexión y la cabeza, con `statement_timeout` sobre `tomar_cabeza()`. Le dice al módulo si quedó registrado y, si no, por qué; el módulo contesta según la tabla del ADR (tests con la cabeza tomada, con los lugares ocupados, con el pool lleno y con otras rutas que siguen respondiendo)».
  - «Con un rechazo del mismo usuario en curso, su lectura publicada contesta igual que si el id rechazado no existiera, también con la cabeza tomada. Un vinculado recibe 503 y nunca 429 (tests)».
  - «El plazo se cumple con dos transacciones encadenadas sobre la cabeza: la primera confirma antes del plazo, la segunda la retiene, y la función contesta sin pasarse (test). Un registro que se confirma al vencer cuenta como no registrado; una conexión que llega tarde se devuelve sin registrar, y el lugar se libera recién entonces (tests)».
  - «Si no se pudo registrar un rechazo o el programa en curso, el log lleva `consulta-no-publicada-sin-registro`, el resultado, el recurso, el `traceId`, el id interno y la empresa, sin nombre ni correo (test)».
  - «El puerto recibe período, usuarios o empresas, y alcance. Con alcance de algunos ramales sale el dato que comparte al menos uno, con los propios y una marca de que hay otros. Un registro mal formado, con un esquema desconocido o con un actor de otro formato deja el resultado incompleto, con su secuencia y su hora (tests)».
  - «El índice parcial se crea en la tabla madre antes de producción. Si ya hay datos cargados, va partición por partición, fuera del migrador».
  - «Solo acceso importa el puerto (test)».
- **T2-07.** El criterio de auditoría pasa a ser: «Cada lectura de un borrador, y cada intento rechazado, se registra con `auditarConsultaNoPublicada`: un registro por pedido, tipo `criterios`, `ramales` y `periodo` en `null`, `version` con su número y `publicacionId` en `null`. Si no se pudo registrar, un rechazo da el mismo 404 y una entrega da 503 (tests)». Además: «el `publicacionId` de una versión publicada es su propio id». Pedir `estado=borrador` sin permiso deja de registrarse, porque no nombra un dato. Si ya está integrada, lo hace una tarea nueva, antes de producción.
- **T2-92.** Suma T2-95 a `depende`. El criterio del rechazo pasa a ser: «La auditoría del rechazo de una lectura se confirma antes de responder 404. Si no se pudo, el mismo 404 y la línea en el log (tests: la respuesta es igual para un id que existe y uno que no, también con la cabeza tomada y con los lugares ocupados)». El 403 de crear, publicar y gestionar designaciones no es una lectura: se sigue auditando antes de responder, como hoy, con `auditar` y no con `auditarConsultaNoPublicada`, con su test. Se agrega: «Un vinculado que lee la versión vigente de los criterios, del procedimiento o del convenio modelo queda registrado con su `publicacionId`; con la auditoría ocupada recibe 503 y quien no es vinculado la recibe igual (tests)». Y también: «Una versión reemplazada del procedimiento o del convenio modelo da 404 a quien no es concesionario, como hoy, y no se registra (test). La vigente la lee un operador de cualquier línea (test)».
- **T2-93.** La regla de cobertura pasa a ser: «Un dato está publicado solo si una publicación nombra ese recurso y esa versión. La publicación guarda la lista en su misma transacción y no se edita. Una versión que se confirma a la vez y no entró en la lista queda sin publicar (test con dos transacciones cruzadas). Un dato sin versión no se puede publicar (test)». `acceso.publicacion.realizada` suma `cubre`: una lista de `recurso` y `version`. Se agrega cómo conoce acceso las versiones de otro módulo (lo abierto de arriba).
- **T2-20.** Suma T2-95 a `depende`, o lo hereda de T2-92.
  - En lugar de «cubre su período y es posterior a su creación»: «Un dato está publicado solo si `cubre` nombra su recurso y su versión. Mientras no se sepa, no está publicado».
  - En lugar de los 403 a un vinculado que lee: «Leer algo no publicado da 404, igual que si no existiera, y queda registrado con `auditarConsultaNoPublicada` (test REQ-ACC-019: un programa versionado después de la última publicación). Lo mismo un operador no vinculado».
  - Se agrega: «Con la auditoría ocupada, un controlador de la concesionaria sin designación de vinculado recibe el programa en curso y queda en el log; uno designado que pide el publicado recibe 503. Un programa futuro sin publicar da 503 al primero y el 404 de siempre al designado (tests)».
  - Se agrega: «Lo publicado también pasa por `exigir` y `filtroDeAlcance` antes de entregarse o registrarse: un subcontratista de un ramal que pide por id el programa publicado de otra línea recibe 404, sin registro, y un vinculado fuera de su alcance también. Pedir por id un programa ya reemplazado por otro publicado da 404 a un operador (tests)».
  - Se agrega: «La lectura del programa en curso usa una reserva propia y chica de conexiones, aparte del pool común (test: con la cabeza tomada y 10 escrituras auditadas esperando, el programa sale)». La reserva la crea `apps/api` y tráfico la recibe: si no entra en T2-20, esa parte va en una tarea de conexión, antes de producción. No alcanza a un subcontratista, porque el plugin lee sus ramales por el pool común: con el pool lleno recibe 404, y el test lo deja dicho.
  - Se agrega: «El programa en curso tiene su propia ruta, sin otros días. La capacidad y las ventanas de trabajo (T2-18) llevan versión. El listado más grande, con todos sus ramales, entra en un registro (test de punta a punta)».
- **T2-18.** Se agrega: «La capacidad comprometida y cada ventana de trabajo llevan recurso y número de versión, y `trafico.ventana-de-trabajo.aprobada` los publica (test)». Se hace antes que T2-20, y sin versión no se podrían publicar.
- **T2-26.** Se agrega: «Ningún webhook a un operador, vinculado o no, lleva algo no publicado: solo la respuesta a su pedido y los cambios de sus trenes (contrato 7.2.10.1; test con una suscripción `trafico.*` y un programa versionado sin publicar: no recibe nada de los demás trenes)». La suscripción de un operador lleva siempre su `empresa` (T2-86).
- **T2-10 y T2-15.** La primera que le muestra capacidad a un operador es **T2-15**: su criterio pide consultar la contratada y la disponible por tramo. El rechazo y el registro van ahí.
  - T2-15 suma T2-92, T2-93 y T2-95 a `depende`. Se agrega: «La capacidad por tramo pasa por el orden del ADR 0025, con tipo `capacidad`, su versión y su `publicacionId`. Un vinculado que pide la de un tramo sin publicar recibe 404 y queda registrado con `auditarConsultaNoPublicada`; la publicada queda registrada con su `publicacionId`; un operador fuera de alcance recibe 404 (tests REQ-ACC-019)».
  - T2-10 suma a `trafico.capacidad.calculada` el recurso y el número de versión del dato. Hoy lleva solo la versión del método, y sin eso T2-15 no puede registrar ni saber si está publicado.
- **T2-14.** Suma T2-93 y T2-95 a `depende`. Se agrega: «Ninguna ruta de esta tarea le muestra capacidad no publicada a un operador, tampoco en los antecedentes ni en el fundamento. Los antecedentes con capacidad no publicada que leen la CNRT o la concesionaria se registran con `auditarConsultaNoPublicada` (tests)». La nota «acá o en T2-15» pasa a decir T2-15, y la de T2-15, lo mismo.
- **T2-81.** Es un reemplazo parcial:
  - En lugar de los 403 a un vinculado que lee y de `auditarConsulta`: «Leer una restricción futura no publicada da 404 y queda registrado con `auditarConsultaNoPublicada`; una publicada queda registrada con su `publicacionId` (test REQ-ACC-019)».
  - En lugar de la forma actual del evento: «`boletines.restriccion.publicada` lleva `restriccionId`, `publicacionId`, `linea`, `publicadaEn` (la última constancia) y `cubre`, la lista de `recurso` y `version`». Es la misma lista que en T2-96.
  - Siguen igual: que está publicada desde la última constancia a todos los destinatarios, con su test de dos operadores y un solo aviso (ahora con 404), y la proyección de `acceso.vinculado.designado`, `acceso.vinculado.revocado` y `acceso.operador.vinculado`.
  - Se agrega: «Cada restricción futura lleva versión. Una que ya rige no pasa por esa función ni da 503 por la auditoría ocupada (test)».
  - No pasa REQ-ACC-019 a `hecho` mientras el texto del requisito no precise la excepción (abajo).
- **T2-96.** El criterio pasa a ser: «Alerta si un vinculado recibió algo con `publicacionId` en `null`, o si esa publicación no existe, no cubre esa versión o no es anterior a la consulta (un test de cada una)». `boletines.restriccion.publicada` lleva `restriccionId`, `publicacionId`, `linea`, `publicadaEn` y `cubre`, igual que en T2-81. Se agrega: «Dice qué alcance cubre y si hay otros ramales. Un informe incompleto no sale como vacío. Lleva siempre el texto: “Puede faltar un intento rechazado, o una lectura del programa en curso por el personal que opera, si no se pudo registrar. Se busca en el log por `consulta-no-publicada-sin-registro`”. Dice desde cuándo hay log disponible solo si está configurado; si no, dice que no se sabe (tests)».
- **`plan/decisiones.md`.** Una fila nueva, sin tocar la del 2026-12-30: «El rechazo de una lectura no publicada se audita antes de contestar. Si no se pudo en 2 s, se contesta el mismo 404 y queda en el log con `consulta-no-publicada-sin-registro`; el informe lo advierte siempre. El programa en curso se le entrega igual al personal que opera, con la misma línea en el log. Descartado: contestar 503, que confirma que el dato existe».
- **REQ-ACC-019 (`plan/requisitos/ACC.md`).** Dice que el intento «queda en la auditoría». Precisar esa excepción es de Lorenzo y va en una PR aparte. Hasta entonces el requisito no pasa a `hecho`.
- **Antes de producción:** definir quién guarda y lee el log, y por cuánto tiempo. Lo decide Lorenzo y ya está pendiente en `plan/handoff-cierre.md`, sección c. Se recomienda guardarlo al menos lo que cubra el informe.

- **Verificación:** lint, límites y trazabilidad con Node 24. La diferencia entre `lock_timeout` y `statement_timeout` se probó con una base propia, ya borrada. Los tests no se corrieron: solo cambian documentos. Los tests y los tipos de todo el repo los corre el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** el ADR 0025 quedó aceptado el 2026-12-30. Fija qué guarda la auditoría cuando alguien consulta información no publicada, o cuando un operador vinculado recibe algo ya publicado; quién lee esas consultas; y qué pasa si la auditoría está ocupada. Los puntos abiertos los resolvió la sesión de revisión, por delegación, y la aceptación la integra Lorenzo. No cambia código.
- **Por qué es sensible:** con esos registros se prueba que ningún operador vinculado leyó algo antes de su publicación (contrato 7.2.10.2; anexo IV 5.2: 5.000 UP por infracción). Lo registrado no se puede corregir ni borrar, y dice qué leyó cada persona (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿se acepta que lo que leyó cada persona salga en la exportación completa, aunque se pida sin datos reservados? Es para el asesor. ¿Está bien que, con la auditoría ocupada, un vinculado no reciba ni lo ya publicado, y que el personal que opera sí reciba el programa en curso, aunque esa lectura quede solo en el log? ¿Y que un intento rechazado que no se pudo registrar también quede solo ahí? Si es así, ¿quién guarda y lee ese log, por cuánto tiempo, y cómo se precisa el texto de REQ-ACC-019?
- **Si está mal:** mientras nada se implemente, se corrige con otro ADR que reemplace a este. Con consultas ya registradas, los campos nuevos valen solo de ahí en adelante.
