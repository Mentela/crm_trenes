---
id: T2-70
titulo: Boletines: esqueleto y SPEC.md, boletines de novedades numerados por línea e incidentes desde sucesos
etapa: 2
modulo: modulos/boletines
estado: hecha
depende: []
requisitos: [REQ-BOL-001]
requiere_humano: true
---

## Objetivo

Crear `modulos/boletines` con el sistema de boletines de novedades, alertas e incidentes del centro de control. Todo lo de boletines lo aprueba una persona.

## Criterio de aceptación

- Crea `modulos/boletines` con `package.json` (`@crm/boletines`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma, y los que consume con los campos que usa (ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo y desde `src/worker.ts` las listas `suscriptores` y `tareas`, para que `apps/api` y `apps/worker` lo monten una sola vez (T2-83 y T2-84) y las tareas siguientes solo sumen.
- Cada boletín de novedades tiene número correlativo por línea (sin huecos ni repetidos aun con emisiones simultáneas), fecha y hora de emisión, tipo (novedad, alerta o incidente), línea, ramal y km, texto y autor; un boletín emitido no se edita ni se borra (la base lo rechaza) (test REQ-BOL-001).
- Un evento de suceso (alta de sucesos, por nombre con esquema propio, lector tolerante, ADR 0009 §3) crea el boletín de incidente vinculado a ese suceso sin volver a cargar sus datos; el suscriptor es idempotente por `evento.id` (test REQ-BOL-001).
- Cada boletín emitido publica `boletines.novedad.emitida` para sucesos, regulatorio y publicación web, documentado en `SPEC.md` (test REQ-BOL-001).
- **Designaciones:** esta tarea crea el registro de designaciones de boletines. Las funciones que el reglamento reserva a una persona (Operador de Control, funcionario facultado, agente autorizado de Vía y Obras, Seguridad Operacional) son designaciones del módulo con usuario, función, línea y vigencia, auditadas, que el caso de uso exige además de `exigir`; no se agregan roles a `plataforma/identidad`. Crear, revocar o cambiar la vigencia de una designación exige, en el caso de uso, el rol `concesionario` en `usuario.roles`, y nadie crea, revoca ni cambia la vigencia de una designación propia (403). Tests de 403 para un operador, para un subcontratista, para la autodesignación, para la autorrevocación y para el cambio de vigencia propio.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- Técnico 9.3.1 inc. 2; anexo 1 del técnico: SO-001 IV.3.2.1 y SO-PE-001 II-III; RO introducción (n) y art. 42
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (designaciones por módulo)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): las designaciones siguen el contrato de designaciones (decisión 5 de T0-31): solo el concesionario designa, sin autodesignación, con línea, vigencia, auditoría y sus tests de 403.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): nadie crea, revoca ni cambia la vigencia de una designación propia (tests de 403 para autodesignación, autorrevocación y cambio de vigencia propio); se enlaza el ADR 0012.
- **Qué se hizo** (todo en `modulos/boletines`, sin montar): migración `0001` con las dos tablas y lo que sostiene la base; reglas en `src/dominio/`; casos de uso en `src/aplicacion/novedades.ts` y `designaciones.ts`; ocho rutas en `src/http/index.ts`; el suscriptor en `src/worker.ts`; cuatro eventos en `src/contratos.ts` y `SPEC.md`.
- **Entró en una sola PR:** cerca de 3000 líneas, la mitad de tests y documentación. Las designaciones van juntas porque emitir una novedad las exige.
- **El número lo pone la base**, no la aplicación: un trigger toma la línea hasta el fin de la transacción y usa el último más uno. Una emisión que se revierte no deja hueco. Si la línea sigue ocupada a los 2 s, 503 y no se guarda nada.
- **Qué se copia del suceso:** su id, su número, la empresa, la línea, el ramal y el km. Nada de personas, víctimas, gravedad ni textos (Ley 25.326, art. 4 inc. 1). El porqué de cada dato está en el `SPEC.md`.
- **Lo que se interpretó, porque el pliego no lo dice claro** («Interpretación: validar con el asesor»):
  - Una novedad o una alerta la emite solo quien tenga vigente la designación de Operador de Control en esa línea. El RO le reserva los boletines de vía (art. 14); se extendió a estos porque la información primaria la da el centro de control (SO-001 IV.3.2.1).
  - Una sola serie por línea para los tres tipos, sin reinicio anual.
  - El boletín de incidente sale solo del suceso: no se carga a mano. Lleva la empresa del suceso.
  - Mientras T2-71 no defina los destinatarios, un boletín de incidente lo ve quien ya puede ver el suceso y la concesionaria en sus líneas y ramales. El de una línea que no es de la concesión, en la concesionaria solo quien tenga toda la concesión a cargo.
  - Una designación empieza hoy o después, y una vencida o revocada no revive. Es regla propia.
- **Queda para T2-71:** la matriz de destinatarios y las entregas, el seguimiento cuando el suceso cambia (`sucesos.suceso-actualizado`), la auditoría de cada lectura y la validación de Seguridad Operacional antes de publicar en la web. Hasta entonces publicación web no puede mostrar un incidente con `boletines.novedad.emitida`.
- **Queda para T2-83:** montar `crearPluginDeBoletines({ db, concesion: { empresa } })` y sumarlo a `apps/api/src/composicion.test.ts`. **Para T2-84:** registrar `suscriptores` y `tareas` y sumarlos a `apps/worker/src/composicion.test.ts`. Hasta que se haga, el alta de un suceso no emite nada. Ninguna de las dos lo monta antes de T2-71.
- **Variables:** ninguna nueva. La API usa `CONCESION_EMPRESA`, que ya lee; el worker, ninguna.
- **Qué queda sin cubrir:**
  - El ramal y el km no se comparan con la red: `ConsultasDeRed` entra con T2-72. Hoy se controla la forma y el alcance.
  - El id de la persona designada no se comprueba contra la identidad.
  - Un boletín con un dato personal en el texto no se puede corregir ni borrar: se emite otro. La ayuda del campo pide no nombrar personas.
  - Quien ve un boletín suyo puede deducir del número que hubo otros en la línea.
  - No se cargan los sucesos anteriores al montaje: los toma solo si el despachador entrega sus eventos (lo decide T2-84).
- **Cambios por las dos lecturas independientes de la PR #690:**
  - El boletín de incidente acepta lo mismo que publica sucesos: cualquier código de línea, km hasta 999.999,999 y la empresa tal como viene. Antes, un suceso fuera de la concesión quedaba sin boletín. Las tres líneas y el km 99.999 quedan como tope de lo que emite una persona, en la ruta y en la base.
  - Comparado campo por campo con el alta de sucesos: línea, km y empresa eran más estrictos y ahora son iguales; el ramal ya era igual; el número acepta todo lo que arma sucesos (`BEL-2027-0001`), no cualquier texto. La fecha y el tipo del suceso no se leen.
  - El de una línea que no es de la concesión lo ve quien ya puede ver el suceso y, en la concesionaria, quien no tiene restricción de líneas ni de ramales. Quien tenga las tres líneas escritas una por una no lo ve si el suceso es de otra empresa.
  - La auditoría de las designaciones lleva «[reservado]» en `usuarioId`, en lo anterior y en lo nuevo.
  - Una persona se compara siempre sin mayúsculas: al emitir, en el filtro, en lo propio y en la base.
  - La migración `0001` se editó: todavía no está integrada.
- **Cambios por la sesión de revisión de la PR #690** (desde `956f2cca`):
  - Ningún cuerpo convierte tipos: un `km` nulo daba 201 y quedaba emitido en el km 0. Ahora es 400, no emite y no consume número. Vale para las cuatro rutas con cuerpo, `version` incluida, y un test falla si una ruta nueva se lo olvida. Suma `@fastify/ajv-compiler` al paquete, en la versión que ya usa `red-ferroviaria`.
  - Tests nuevos de reglas que ya se cumplían y nada cuidaba: el ramal en la lectura y al emitir, la revocación sin confirmar (también si tarda más de 2 s), la hora leída con el turno tomado (API y suscriptor) y el cursor de designaciones. Los de esperas usan dos conexiones y miran `pg_locks`.
  - El texto del boletín de incidente nombra la empresa y dice quién ve los datos: el número del suceso es único solo dentro de una empresa. Sucesos no le pone tope al código de la empresa: si el texto no entra en la columna, se corta con «…» y la empresa entera queda en su campo.
  - La base rechaza una designación propia también por quien designa (`designado_por`), no solo por el último cambio.
  - La validación de Seguridad Operacional se cita con SO-001 IV.3.1.4. IV.3.1.3 es la confidencialidad.
  - En el `SPEC.md`: el orden lo da el número y los relojes van sincronizados; quien tiene restricción de ramales no ve ni registra designaciones; el acceso a un incidente queda fijado con el ramal del alta; la CNRT lo ve antes de la validación, y por qué.
- **Asserts que cambian en tests existentes:** ninguno de otra tarea. De esta misma PR, tres, porque lo pide la revisión:
  - `incidentes.test.ts`, «queda vinculado al suceso, numerado…»: exigía el texto «Incidente vinculado al suceso BEL-2027-0001. Sus datos se consultan en el suceso.». Ahora exige, igual de exacto, «Incidente vinculado al suceso BEL-2027-0001 de la empresa concesionaria. Los datos del suceso los ve quien tenga acceso a él.».
  - `incidentes.test.ts`, «un evento que no se puede leer falla solo él…»: exigía que la línea `roca` fuera ilegible. Ahora `roca` tiene su boletín, y la línea ilegible es un nombre con espacios o con mayúsculas. Se suman un km negativo y uno que no entra en la columna.
  - `designaciones.test.ts`, «el concesionario designa a una persona como…»: exigía `usuarioId` en claro en la auditoría. Ahora exige «[reservado]».
- **Verificación, con dos procesos:** lint, tipos del paquete, límites y trazabilidad en verde; `modulos/boletines` completo (7 archivos, 94 tests, con los de la revisión); `apps/api`, `apps/worker`, `plataforma/db`, `herramientas` y las definiciones de eventos (95 archivos, 1630 tests; diez archivos, 151 tests, se corrieron aparte porque piden MinIO). La corrida completa y la cobertura quedan para el CI.
- **Verificación de los tres puntos, con dos procesos:** lint, tipos del paquete, límites y trazabilidad en verde; `modulos/boletines` entero y los tests de `apps/api` y `apps/worker` que llevan listas de módulos (32 archivos, 506 tests).
- **Reglas rotas a propósito:** ocho, de a una (los tres candados, la exigencia de la designación, el alcance ampliado y el filtro del listado, del cursor y de las designaciones). Las ocho hicieron fallar tests.
- **Verificación de la vuelta de la sesión de revisión, con dos procesos:** lint, tipos del paquete, límites y trazabilidad en verde; `modulos/boletines` entero y `composicion.test.ts` de `apps/api` y `apps/worker` (9 archivos, 183 tests).
- **Reglas rotas a propósito en esa vuelta:** ocho, de a una: el ramal al leer, el ramal al emitir, el modo compartido de la designación, reponer `lock_timeout`, la hora antes del turno (API y suscriptor), el alcance del cursor de designaciones y una ruta sin el validador. Cada una hizo fallar solo sus tests, salvo la última, que hizo fallar además los de esa ruta. Los de tipos, el texto y el check se vieron en rojo antes del código.
- **Orden de los tests:** los de las rutas y los del suscriptor se escribieron y se vieron en rojo antes que el código. Los de la migración, las reglas puras, los contratos y el montaje, después.
- **Revisión:** dos lecturas independientes de la PR #690, con tres puntos, y la sesión de revisión, con ocho. Cada uno que cambia el código se corrigió con su test visto en rojo antes.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** Hay un registro nuevo de boletines de novedades, alertas e incidentes del centro de control, numerados por línea, que no se editan ni se borran. Cuando se registra un suceso, también fuera de la concesión, el sistema emite solo el boletín de incidente, con el número del suceso, la empresa y dónde fue, sin copiar personas, víctimas ni textos. También hay un registro de quién cumple cada función que el reglamento reserva a una persona. Solo la concesionaria designa, y nadie toca su propia designación. Todavía no está conectado a la aplicación. No emite boletines de vía, no da vía libre y no autoriza trenes.
- **Por qué es sensible:** La información de un incidente es confidencial (SO-001 IV.3.1.3) y los datos de personas no se copian de más (Ley 25.326, art. 4). Además, las designaciones deciden quién puede actuar como Operador de Control en el sistema.
- **Qué mirar:** Hasta que se defina la matriz de destinatarios, un boletín de incidente lo ve quien ya puede ver ese suceso y, además, la concesionaria en sus líneas y ramales aunque el suceso sea de otra empresa. Si la línea no es de la concesión, en la concesionaria lo ve solo quien tenga toda la concesión a cargo. ¿Está bien? ¿Y que una novedad o una alerta la emita solo un Operador de Control designado en la línea? Ese acceso queda fijado con la línea y el ramal del alta: si después se corrige el ramal del suceso, lo sigue viendo quien lo veía. T2-71 lo recalcula, y T2-83 y T2-84 no conectan el módulo antes. Además, la CNRT ve el incidente antes de que lo valide Seguridad Operacional, y T2-71 no se lo demora: SO-001 IV.3.1.4 pide esa validación para el comunicado oficial, el contrato 24.3.1 obliga a informarle los hechos relevantes en 24 h y SO-001 IV.3.2.1 pide un parte diario para ella. Interpretación: validar con el asesor.
- **Si está mal:** Una empresa podría enterarse de un incidente ajeno: de su número, su línea, su ramal y su km, no de las personas. O el centro de control no podría emitir una novedad por falta de una designación. Quién ve y quién emite se cambia en el código, sin tocar los boletines ya emitidos. Lo escrito en un boletín no se puede corregir ni borrar.
