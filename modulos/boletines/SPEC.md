# Módulo de boletines y avisos operativos

Paquete `@crm/boletines`, esquema `boletines`. Registra y numera los boletines de novedades, alertas e incidentes del centro de control, y lleva las designaciones de las personas que cumplen las funciones reservadas por el reglamento. Fuentes: técnico 9.3.1 inc. 2; anexo 1 del técnico, SO-001 IV.3.2.1 y SO-PE-001 II-III; RO, introducción (n) y arts. 14, 42 y 43. Requisitos: [plan/requisitos/BOL.md](../../plan/requisitos/BOL.md).

## Límite con la seguridad vital

**Este módulo registra y distribuye novedades. No emite boletines de vía, no da vía libre y no autoriza el movimiento de ningún tren.** Quien concede la vía libre es el Operador de Control, con la AUV y los boletines de vía (RO art. 14), y las funciones de seguridad vital quedan en el STC ([docs/arquitectura.md](../../docs/arquitectura.md), «Fuera de alcance»). Un boletín de novedades no reemplaza a ninguno de los dos: que diga «vía liberada» no libera nada, y ningún módulo puede usar `boletines.novedad.emitida` para habilitar una circulación. Los boletines de vía llegan con T2-72, en sus propias tablas y con su propia serie.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con su artículo: catálogos, el texto y el km de un boletín (`novedades.ts`), el lector del evento de sucesos (`sucesos.ts`) y la vigencia de las designaciones (`designaciones.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica |
| `src/http/` | `crearPluginDeBoletines(dependencias)`, el plugin de Fastify |
| `src/db/` | Tipos de Kysely y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores`, `tareas` y `crearSuscriptoresDeBoletines({ reloj? })` |
| `src/contratos.ts` | Lo único que puede importar otro módulo |

## Montaje

Todavía no está montado: lo hacen T2-83 (API) y T2-84 (worker).

- `crearPluginDeBoletines({ db, concesion: { empresa }, reloj? })`: `db` es el Kysely de la base con `crm_app`; `concesion.empresa`, la empresa concesionaria como viene en el token (`CONCESION_EMPRESA`, que la API ya lee). Rutas bajo `/boletines`.
- `suscriptores` y `tareas`: no necesitan configuración. Los suscriptores escriben con `crm_worker`.

## Boletines de novedades (REQ-BOL-001)

- **Qué lleva**: número, fecha y hora de emisión, tipo (`novedad`, `alerta` o `incidente`), línea, ramal, km (tres decimales), texto y autor (`usuario:<id>` o `sistema:<proceso>`).
- **Número**: correlativo por línea, desde 1, sin reinicio anual y una sola serie para los tres tipos. El requisito no dice si se reinicia ni si cada tipo lleva la suya («Interpretación: validar con el asesor»). **Lo pone la base** (trigger `numerar`): toma la línea hasta el fin de la transacción y usa el último más uno. Dos emisiones a la vez se esperan; si una se revierte, su número queda para la siguiente. Como nada se borra, no hay huecos ni repetidos. La espera tiene un tope de 2 s: después, 503 `numeracion-ocupada` con `Retry-After`, y no se guarda nada.
- **Hora de emisión**: el reloj del módulo, leído con el turno tomado. Las horas siguen el orden de los números mientras el reloj sea el mismo: las novedades usan el de la API y los incidentes el del worker. Si no coinciden, un boletín puede llevar una hora anterior a la del número que lo precede. El orden lo da el número, y los relojes de los dos procesos van sincronizados.
- **Los cuerpos no convierten tipos**: un nulo, un booleano, una lista o un número escrito como texto es 400 y no emite nada. Vale para todas las rutas que reciben un cuerpo (`validarSinConvertirTipos`). La URL y el query se convierten, porque ahí todo llega como texto.
- **No se edita ni se borra**: `crm_app` no tiene el permiso y la base lo rechaza con un trigger, también a la dueña. Un error se corrige con otro boletín.
- **Quién emite una novedad o una alerta**: la concesionaria (403 a los demás), en una línea y un ramal de su alcance (404), con la designación vigente de Operador de Control en esa línea (403). El RO reserva a esa función los boletines de vía; se exige también acá porque la información primaria la da el centro de control (SO-001 IV.3.2.1). «Interpretación: validar con el asesor».
- **El de incidente no se carga a mano**: nace del suceso, con su vínculo.
- **Dónde puede ser**: lo que emite una persona es de una de las tres líneas de la concesión y hasta el km 99.999 (400; también lo exige la base). El de incidente lleva la línea y el km del suceso, sean cuales sean.
- **El ramal y el km no se comparan con la red todavía**: el puerto `ConsultasDeRed` entra con T2-72. Hoy se controla la forma y el alcance del usuario.

### El boletín de incidente

El suscriptor `boletines.incidentes-desde-sucesos` recibe el alta de un suceso y emite su boletín en la transacción del worker, sin que nadie cargue nada. **Un suceso tiene un solo boletín de incidente**: el mismo evento otra vez, también a la vez, no emite otro ni consume un número. Un suceso que cambia después no toca el boletín; el seguimiento es de T2-71 (REQ-BOL-003).

**El número del suceso es único solo dentro de una empresa.** Sucesos numera por empresa: dos pueden tener `BEL-2027-0001`, y las dos generan su boletín en la serie de Belgrano. Por eso el texto nombra la empresa. El vínculo que no se repite es `sucesoId`.

**Ningún suceso queda sin su boletín.** Sucesos registra lo que ocurrió aunque caiga fuera de la concesión: no lo rechaza, lo marca (`fueraDeLaConcesion`). El boletín acepta lo mismo: cualquier código de línea y de ramal (`^[a-z0-9][a-z0-9-]*$`), un km de 0 a 999.999,999 (`numeric(9, 3)`) y la empresa tal como la publica sucesos. Una línea que no es de la concesión tiene su propia serie, como las demás.

Qué se copia del suceso, y por qué (Ley 25.326, art. 4 inc. 1: datos adecuados, pertinentes y no excesivos):

| Dato | Por qué |
| --- | --- |
| `sucesoId` | Es el vínculo |
| `numero` | Es como las personas citan el suceso; va en el texto. Solo es único dentro de la empresa |
| `empresaId`, `linea`, `ramal` | Deciden quién lo puede ver (contrato 7.2.10.2) y la serie. La empresa va también en el texto |
| `km` | El boletín lleva su ubicación (REQ-BOL-001) |

**No se copia nada más**: ni personas, ni víctimas (tampoco cuántas), ni clase o gravedad, ni horas, ni textos escritos a mano, aunque el evento los traiga. El texto es fijo: «Incidente vinculado al suceso N de la empresa E. Los datos del suceso los ve quien tenga acceso a él.». Rigen los permisos de sucesos: la concesionaria ve el boletín de un suceso ajeno, pero ese suceso le da 404. La empresa va con su código, como viene en el evento; si es tan largo que el texto no entra en la columna (4000), se corta con «…» y queda entera en `empresaId`. El número del suceso y los códigos no admiten espacios: una descripción puesta por error en el número no se copia.

### Quién ve un boletín

Hasta que T2-71 defina los destinatarios, la validación de Seguridad Operacional y la auditoría de cada lectura (REQ-BOL-002 y REQ-BOL-004), rige lo más conservador, porque la información de un incidente es confidencial (SO-001 IV.3.1.3):

- **Quien ya puede ver el suceso**: el boletín de incidente tiene la empresa, la línea y el ramal del suceso, y se autoriza con la misma regla. Un operador ve el del suceso que registró su empresa.
- **La concesionaria**, en las líneas y ramales de su alcance, también si el suceso es de otra empresa: el centro de control es suyo.
- **El de una línea que no es de la concesión**, solo quien ya puede ver el suceso y quien en la concesionaria tenga toda la concesión a cargo (sin restricción de líneas ni de ramales). A alguien de la concesionaria con parte de las líneas o de los ramales no le aparece el de otra empresa.
- **Las novedades y alertas** son de la concesionaria: las ve quien tenga su empresa, la línea y el ramal en el alcance.
- **El acceso al boletín de incidente queda fijado con la línea y el ramal del alta.** Si después se corrige el ramal del suceso, el boletín lo sigue viendo quien lo veía, y quien pasó a ver el suceso no lo ve. T2-71 lo recalcula cuando llega `sucesos.suceso-actualizado`. Por eso T2-83 y T2-84 no montan este módulo antes de T2-71.
- **Los demás reciben 404**, igual que si no existiera, y no lo encuentran por el número (`?linea=…&numero=…` da una lista vacía) ni paginando. Quien ve un boletín suyo sí ve su número, y de ahí puede deducir que hubo otros: es propio de una serie por línea.
- La CNRT lee lo que tenga en su alcance, en solo lectura, con cada consulta auditada por la plataforma (técnico 10.2). **Ve el incidente antes de que lo valide Seguridad Operacional**, y T2-71 no se lo demora: la validación es para el comunicado oficial (SO-001 IV.3.1.4), el contrato 24.3.1 obliga a informarle los hechos relevantes en 24 h y SO-001 IV.3.2.1 pide un parte diario para ella. «Interpretación: validar con el asesor».

## Designaciones (ADR 0012, punto 2)

Una persona, una función, una línea y su vigencia. Funciones: `operador_de_control` (RO arts. 14 y 43), `funcionario_facultado` (boletines de servicio, RO art. 43), `agente_de_via_y_obras` (precauciones, RO de Belgrano art. 352) y `seguridad_operacional` (la validación antes de difundir, SO-001 IV.3.1.4). Hoy solo se exige la primera; las demás las usan las tareas siguientes.

- **Solo la concesionaria** las crea, cambia, revoca y lee: 403 a un operador, un subcontratista, la CNRT y un concesionario de otra empresa, exista o no lo que piden. Una línea fuera del alcance, 404.
- **Alguien de la concesionaria con restricción de ramales no ve ni registra designaciones** (404, y el listado vacío): son de la línea entera, y no tiene la línea entera a cargo.
- **Nadie toca la propia**: crear, revocar o cambiar la vigencia de una designación de uno mismo es 403. Lo exige también la base, sobre quien designa y sobre quien hace el último cambio.
- **Vigencia**: días de la Argentina, los dos incluidos; sin fin, hasta que se revoca. Se mira al momento del acto, con el reloj inyectado. Desde que se revoca no vale más, tampoco ese día. Una revocación y un acto simultáneos se ordenan: el acto toma la designación en modo compartido.
- **Lo que ya corrió no se reescribe**: empieza hoy o después (422), el comienzo cambia solo si no llegó, el fin no va antes de hoy, y una vencida o revocada no revive (409). Regla propia.
- **No se superponen**: dos de la misma persona, función y línea en los mismos días dan 409 `designacion-superpuesta`, también si llegan a la vez. Lo ordena la base. Varias personas con la misma función en una línea sí: hay turnos.
- **Versión**: el cambio y la revocación llevan la que se vio (409 si cambió).
- **Una persona es su id sin distinguir mayúsculas**, en todos lados: al emitir, para saber si es la propia, para que no se superpongan y en el filtro `usuarioId`. Es una sola regla, en la base (`boletines.clave_de_persona`) y en el dominio (`esLaMismaPersona`). Se guarda como se escribió.
- **El id no se comprueba contra la identidad**: el módulo no tiene cómo. Una designación para un id que no existe no habilita a nadie.

## Datos de personas (Ley 25.326)

- **El texto de un boletín** es lo único escrito a mano. La ayuda pide no nombrar personas. No va a la auditoría (lleva «[reservado]»), que no se corrige y sale entera en la entrega final (técnico 9.2.6), ni al evento. Está en la fila, que no cambia, y su columna está marcada `reservado`: no sale en una exportación sin datos reservados.
- **El usuario designado** va por su id, nunca por su nombre. Está marcado `reservado` en su columna y en los eventos. La auditoría lleva «[reservado]» en lo anterior y en lo nuevo, por lo mismo que el texto; el recurso tiene el id de la designación, y con él se llega a la fila. Quien hace el cambio (`actor`, `designadoPor` y `actualizadaPor`) queda en claro, como en todo el sistema.

## Eventos que publica

Todos son internos: ninguno sale por webhook (SO-001 IV.3.1.3). Nombre, versión y forma en `src/contratos.ts`.

### `boletines.novedad.emitida` · versión 1

Se emitió un boletín, de cualquier tipo. Para sucesos, regulatorio y publicación web.

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `boletinId` | string | `bno_…` |
| `numero` | integer | Correlativo de la línea |
| `tipo` | string | `novedad`, `alerta` o `incidente` |
| `empresaId`, `linea`, `ramal`, `km` | string y number | Dónde, y con qué autoriza quien recibe. En uno de incidente, la línea y el km son los del suceso: la línea puede no ser de la concesión |
| `emitidoEn` | string | ISO 8601 en UTC; también es el `ocurrido` del evento |
| `sucesoId` | string o null | Solo en uno de incidente |

No lleva el texto ni el autor: quien los necesite los lee con permiso (`GET /boletines/novedades/:id`) o, desde otro módulo, por un puerto de consulta (ADR 0009 §2) que se agrega con el primer consumidor. **Publicación web no puede mostrar un incidente con este evento**: hace falta la validación de Seguridad Operacional (REQ-BOL-004, T2-71).

Reservados: ninguno.

### `boletines.designacion.creada` · versión 1

`designacionId`, `empresaId`, `linea`, `funcion`, `usuarioId`, `vigenteDesde` y `vigenteHasta` (`AAAA-MM-DD`; `null` sin fin), `revocadaEn` (ISO 8601 o `null`) y `version`. Un módulo que la necesite la proyecta desde acá (ADR 0012).

Reservados: `usuarioId`.

### `boletines.designacion.vigencia-cambiada` · versión 1

Los mismos campos, con la vigencia nueva y la versión que sigue.

Reservados: `usuarioId`.

### `boletines.designacion.revocada` · versión 1

Los mismos campos, con `revocadaEn`.

Reservados: `usuarioId`.

## Eventos que consume

| Evento | Versión | Campos que usa |
| --- | --- | --- |
| `sucesos.suceso-registrado` | 1 | `sucesoId`, `numero`, `empresaId`, `linea`, `ramal`, `km` |

Por su nombre y con un esquema propio, sin importar `@crm/sucesos` (ADR 0009 §3). Los demás campos se ignoran. Si falta uno de los seis, no tiene la forma esperada o el evento es de otra versión, el handler falla con `EventoDeSucesoIlegible`, que nombra los campos y nunca sus valores. Cada evento se maneja en su propia transacción: ese queda en las fallas del worker y los demás siguen. Una versión que no se conoce no se ignora: sería perder incidentes sin que nadie lo vea.
