---
id: T2-94
titulo: Auditoría: prioridad alta: ADR de la lectura de consultas de varios módulos y de sus campos
etapa: 2
modulo: plataforma/auditoria
estado: bloqueada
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
- **El costo de la cabeza** sale de una prueba propia, con base local y máquina compartida. No se volvió a medir. Los valores de 1 s, 3 y 1 y el ejemplo de volumen son propuestas, no medidas.
- **Agregado al escribirlo, para que la sesión de revisión lo confirme:**
  - Una lectura de algo no publicado da 404 también en tráfico y boletines. T2-20 y T2-81 pedían 403, que confirma que existe; es lo ya decidido para T2-92 en `plan/decisiones.md`.
  - El texto fijo del informe nombra también el programa en curso que no se pudo registrar, no solo los rechazos.
  - En acceso, publicar una versión de los criterios, o que empiece a regir una del procedimiento o del convenio modelo, cuenta como la publicación de esa versión. Sin esto, la vigente quedaría «no publicada» y ningún operador la leería.
  - Un dato de toda la línea lo ve quien tiene alcance de algunos ramales; uno sin línea, solo quien no está restringido por línea, como hoy.
- **Queda abierto, para T2-93:** acceso publica capacidad y programación, pero las versiones están en tráfico. Cómo las conoce tiene que caber en el ADR 0009, que admite puertos solo para datos maestros, o en eventos. Si no cabe, es otro ADR.
- **Frases que `pr.mjs` tomaba por otra cosa.** Se cambiaron porque el sentido es el mismo:
  - Línea «Estado». Antes: «Decide: la sesión de revisión, por delegación (ADR 0022): no reemplaza a otro ADR ni cambia los controles». Después: «Decide: la sesión de revisión, por delegación (ADR 0022): deja vigentes todos los ADR anteriores y no cambia los controles».
  - Campo `resultado`. Antes: «`permitida` o `rechazada`». Después: «Si se permitió o se rechazó, con los dos valores que fija el criterio de T2-94». Los valores no cambian: son `permitida` y `rechazada`.
- **Para T2-95, el índice:** va sobre una tabla particionada. No se puede crear con `concurrently` en la tabla madre, y el migrador corre cada archivo en una transacción. Creado con la tabla cargada, frena toda escritura auditada mientras dura.

### Si se acepta: qué cambia en cada tarea

Lo hace una PR de plan; esta no toca esas tareas.

- **T2-95.** El criterio de los campos pasa a ser:
  - «`auditarConsultaNoPublicada` recibe el `Usuario` y una conexión sin transacción abierta, arma el actor (`cnrt:<id>` o `usuario:<id>`) y guarda los campos del ADR 0025. `resultado` es `permitida` o `rechazada`; `version` es obligatoria; `ramales` es `null` o una lista no vacía. `auditar()` rechaza la acción `consulta-no-publicada` (tests)».
  - «Toma un lugar (3 por proceso, 1 por usuario) y espera la cabeza hasta 1 s. Le dice al módulo si quedó registrado y, si no, por qué; el módulo contesta según la tabla del ADR (tests con la cabeza tomada, con los lugares ocupados y con otras rutas que siguen respondiendo)».
  - «Si no se pudo registrar un rechazo o el programa en curso, el log lleva `consulta-no-publicada-sin-registro`, el resultado, el recurso, el `traceId`, el id interno y la empresa, sin nombre ni correo (test)».
  - «El puerto recibe período, usuarios o empresas, y alcance. Con alcance de algunos ramales sale el dato que comparte al menos uno, con los propios y una marca de que hay otros. Un registro mal formado, con un esquema desconocido o con un actor de otro formato deja el resultado incompleto, con su secuencia y su hora (tests)».
  - «El índice parcial se crea en la tabla madre antes de producción. Si ya hay datos cargados, va partición por partición, fuera del migrador».
  - «Solo acceso importa el puerto (test)».
- **T2-07.** El criterio de auditoría pasa a ser: «Cada lectura de un borrador, y cada intento rechazado, se registra con `auditarConsultaNoPublicada`: un registro por pedido, tipo `criterios`, `ramales` y `periodo` en `null`, `version` con su número y `publicacionId` en `null`. Si no se pudo registrar, un rechazo da el mismo 404 y una entrega da 503 (tests)». Además: «el `publicacionId` de una versión publicada es su propio id». Pedir `estado=borrador` sin permiso deja de registrarse, porque no nombra un dato. Si ya está integrada, lo hace una tarea nueva, antes de producción.
- **T2-92.** Suma T2-95 a `depende`. El criterio del rechazo pasa a ser: «La auditoría del rechazo de una lectura se confirma antes de responder 404. Si no se pudo, el mismo 404 y la línea en el log (tests: la respuesta es igual para un id que existe y uno que no, también con la cabeza tomada y con los lugares ocupados)». El 403 de crear, publicar y gestionar designaciones no cambia: no es una lectura. Se agrega: «Un vinculado que lee la versión vigente de los criterios, del procedimiento o del convenio modelo queda registrado con su `publicacionId`; con la auditoría ocupada recibe 503 y quien no es vinculado la recibe igual (tests)».
- **T2-93.** La regla de cobertura pasa a ser: «Un dato está publicado solo si una publicación nombra ese recurso y esa versión. La publicación guarda la lista en su misma transacción y no se edita. Una versión que se confirma a la vez y no entró en la lista queda sin publicar (test con dos transacciones cruzadas). Un dato sin versión no se puede publicar (test)». `acceso.publicacion.realizada` suma `cubre`: una lista de `recurso` y `version`. Se agrega cómo conoce acceso las versiones de otro módulo (lo abierto de arriba).
- **T2-20.** Suma T2-95 a `depende`, o lo hereda de T2-92.
  - En lugar de «cubre su período y es posterior a su creación»: «Un dato está publicado solo si `cubre` nombra su recurso y su versión. Mientras no se sepa, no está publicado».
  - En lugar de los 403 a un vinculado que lee: «Leer algo no publicado da 404, igual que si no existiera, y queda registrado con `auditarConsultaNoPublicada` (test REQ-ACC-019: un programa versionado después de la última publicación). Lo mismo un operador no vinculado».
  - Se agrega: «Con la auditoría ocupada, un controlador de la concesionaria sin designación de vinculado recibe el programa en curso y queda en el log; uno designado que pide el publicado recibe 503. Un programa futuro sin publicar da 503 al primero y el 404 de siempre al designado (tests)».
  - Se agrega: «El programa en curso tiene su propia ruta, sin otros días. La capacidad y las ventanas de trabajo (T2-18) llevan versión. El listado más grande, con todos sus ramales, entra en un registro (test de punta a punta)».
- **T2-26.** Se agrega: «Ningún webhook a un operador, vinculado o no, lleva algo no publicado: solo la respuesta a su pedido y los cambios de sus trenes (contrato 7.2.10.1; test con una suscripción `trafico.*` y un programa versionado sin publicar: no recibe nada de los demás trenes)». La suscripción de un operador lleva siempre su `empresa` (T2-86).
- **T2-81.** El criterio pasa a ser: «Cada restricción futura lleva versión. Al publicarse, `boletines.restriccion.publicada` lleva `publicacionId`, `linea`, `publicadaEn` y `cubre`. Un vinculado que lee una no publicada recibe 404 y queda registrado con `auditarConsultaNoPublicada`; una publicada queda registrada con su `publicacionId` (test REQ-ACC-019). Una restricción que ya rige no pasa por esa función ni da 503 por la auditoría ocupada (test)».
- **T2-96.** El criterio pasa a ser: «Alerta si un vinculado recibió algo con `publicacionId` en `null`, o si esa publicación no existe, no cubre esa versión o no es anterior a la consulta (un test de cada una)». La forma de `boletines.restriccion.publicada` suma `publicacionId` y `cubre`. Se agrega: «Dice qué alcance cubre y si hay otros ramales. Un informe incompleto no sale como vacío. Lleva siempre el texto: “Puede faltar un intento rechazado, o una lectura del programa en curso por el personal que opera, si no se pudo registrar. Se busca en el log por `consulta-no-publicada-sin-registro`” (tests)».

- **Verificación:** lint, límites, trazabilidad y tipos de `plataforma/auditoria` con Node 24. Los tests no se corrieron: solo cambian documentos. Los tests y los tipos de todo el repo los corre el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** se propone, en el ADR 0025, qué guarda la auditoría cuando alguien consulta información no publicada, o cuando un operador vinculado recibe algo ya publicado; quién lee esas consultas; y qué pasa si la auditoría está ocupada. Los puntos abiertos los resolvió la sesión de revisión. No cambia código.
- **Por qué es sensible:** con esos registros se prueba que ningún operador vinculado leyó algo antes de su publicación (contrato 7.2.10.2; anexo IV 5.2: 5.000 UP por infracción). Lo registrado no se puede corregir ni borrar, y dice qué leyó cada persona (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿se acepta que lo que leyó cada persona salga en la exportación completa, aunque se pida sin datos reservados? Es para el asesor. ¿Está bien que, con la auditoría ocupada, un vinculado no reciba ni lo ya publicado, y que el personal que opera sí reciba el programa en curso, aunque esa lectura quede solo en el log? ¿Y que un intento rechazado que no se pudo registrar también quede solo ahí?
- **Si está mal:** mientras nada se implemente, se cambia el ADR. Con consultas ya registradas, los campos nuevos valen solo de ahí en adelante.
