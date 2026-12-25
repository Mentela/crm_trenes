---
id: T1-442
titulo: Sucesos: revisar los registrados antes de cargar la red
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-RED-001]
requiere_humano: true
---

## Objetivo

Un suceso guarda si su ubicación cae fuera de la concesión según la red que había al registrarlo. Si la red se carga después, los registrados antes quedan marcados «fuera de la concesión» aunque no lo estén, y nadie los revisa.

## Criterio de aceptación

- Con permiso y alcance sobre la línea, una persona pide revisar los sucesos registrados antes de cargar la red. Primero ve cuáles cambiarían y a qué valor; después confirma, con motivo obligatorio.
- Nunca se corrige en silencio: ni al cargar la red ni en un proceso automático.
- De cada suceso corregido quedan el valor anterior, el nuevo, quién y cuándo, en la misma transacción que la auditoría y el evento.
- Lo ya presentado o comunicado (partes, registros, comunicaciones) no cambia. Si el suceso figura en uno, la vista previa lo dice.
- Repetir la confirmación no cambia nada. Dos personas a la vez no pisan el valor anterior, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 24.3; REQ-RED-001.

## Notas

- **Sensible:** cambia un dato que entra en presentaciones ante la autoridad. Prioridad alta desde la PR #510: toca comunicaciones a la autoridad y un permiso de la base.
- Mientras tanto, en producción la red se carga antes de habilitar el registro de sucesos (`plan/handoff-cierre.md`, sección c).
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.

### Qué se hizo

- `GET /sucesos/revision-de-ubicaciones` es la vista previa: mira de a 50 los sucesos de la línea marcados fuera de la concesión, en una transacción de solo lectura, y devuelve los que hoy caen adentro. `POST` en la misma ruta corrige los que la persona vio, con motivo, todos o ninguno. Los ubica el mismo puerto que el alta y la edición (`ConsultasDeRed.tramo`), a la fecha del suceso. El detalle está en `modulos/sucesos/SPEC.md`, «Revisión de los sucesos registrados antes de cargar la red».
- Migración 0035: `textos_de_la_auditoria` admite el tipo `motivo_de_correccion`. No cambia ninguna fila. El motivo sale en el expediente solo con los datos reservados.
- **Qué dice el expediente de un suceso corregido:** la misma migración crea `correcciones_de_ubicacion`, con el suceso, la marca y el tramo anteriores y los nuevos, la versión y la hora, sin el motivo ni quién. Se escribe en la transacción de la corrección y sale en el expediente también sin los datos reservados: uno entregado después de corregir explica por qué no coincide con uno anterior. `crm_app` solo la lee y le agrega. Es la condición de la sesión de revisión, en la PR #510, para corregir los ya informados.
- **Informados:** se corrigen, como ya permite `PATCH /sucesos/:id`; lo aceptó la sesión de revisión en la PR #510. La marca no es uno de los once datos del aviso ni va en el parte, el registro semestral o las comunicaciones.
- **Cerrados:** no se corrigen. Es una decisión nuestra (la base también lo rechaza), no algo que pida un artículo: el técnico 8.3 regula la investigación, su informe y la preservación de las evidencias. La vista previa los muestra con su impedimento. La sesión de revisión lo aceptó en la PR #510. Lo mismo un suceso cuyo ramal es de otra línea.
- **Plazos:** ningún reloj depende de la marca. No se recalculan, y un test compara los relojes antes y después.
- **Otros módulos:** `sucesos.suceso-actualizado` lo escucha `modulos/ambiente`, que no lee la marca ni el tramo.
- **Qué ve cada rol en `figuraEn`:** lo que dice la tabla, que sigue a las demás rutas del módulo con una diferencia. No mira la línea del documento: si el suceso cambió de línea después de emitido un parte o un registro, quien ve entera solo la línea nueva se entera de que figura en uno de la otra. Ve el tipo, la cantidad y si se envió. Es un límite declarado, aceptado por la sesión de revisión en la PR #510: a quien corrige le sirve saberlo. Lo que no ve va en `noSeMuestran`, con el mismo valor haya o no documentos.

  | Tipo | Quién lo ve |
  | --- | --- |
  | Parte diario y registro semestral | Quien tiene en su alcance todas las empresas y la línea entera (`veTodasLasEmpresas`). Un operador, un subcontratista o un concesionario limitado a su empresa, no |
  | Pedido de una autoridad | Un `concesionario` de la empresa del suceso, el único que puede exportar ese expediente. Ninguna otra ruta dice que hubo un pedido: que él vea la cantidad es una decisión de esta tarea |
  | Comunicación, aviso, aviso de demanda y expediente presentado | Quien puede leer el suceso, también un operador o un subcontratista |
  | Lectura de datos reservados | Nadie: no se cuenta ni se dice |

  La CNRT no entra a esta ruta: pide escritura (403).
- **Pedido de una autoridad:** `enviados` es `null`, porque no se sabe si se entregó. El rechazado por una evidencia alterada deja la misma fila; la diferencia está solo en la auditoría, que es de otro esquema. La cuenta no incluye los pedidos anteriores a la migración 0033 (T1-473).
- Dentro de un pedido no se repite la consulta a la red para el mismo ramal, km y fecha.
- Repetir la confirmación responde 409 y no cambia nada: la versión que se vio ya no es la vigente.

### Qué falta o no se probó

- Los bienes afectados de un daño guardan su propia marca y son inalterables: no se revisan ni se corrigen. Es un límite declarado, sin otra tarea.
- La cuenta de los pedidos de una autoridad no incluye los anteriores a la migración 0033: antes de T1-473 la autoridad quedaba solo en la auditoría, que este módulo no lee. Puede haber más de los que dice.
- `correcciones_de_ubicacion` guarda las correcciones de esta ruta. Si se edita con `PATCH /sucesos/:id` el km, el ramal, la hora u otro dato de un suceso ya informado, el expediente siguiente no dice que cambió. Es anterior a esta tarea y queda para otra, antes de entregar el primer expediente real.
- La vista previa no dice en qué estados de situación figuró un suceso. El dato está: cada informe emitido guarda en `informes.emitidos` el número de sus sucesos, y esta vista no lo consulta. Tampoco dice en qué exportaciones completas: de esas no se guarda qué sucesos llevaron.
- A la red se le pregunta de a una ubicación, hasta 50 por página y unas 5 lecturas cada una; al confirmar, con los sucesos bloqueados. Una consulta por lote sería un método nuevo de `ConsultasDeRed`, que es de `red-ferroviaria`: queda para otra tarea.
- Los que se marcaron dentro de la concesión no se revisan, aunque después se haya corregido la red.
- No hay pantalla: es solo la API.
- La red de los tests es la de memoria del módulo, no la tabla de `red-ferroviaria`.
- La fila del procedimiento de `plan/handoff-cierre.md` (sección c) sigue como estaba: esta tarea no toca ese archivo.
- **Revisión:** la hicieron dos revisores en contexto limpio sobre `59c6710`. Encontraron cinco problemas, tres de gravedad media y dos baja, y se corrigieron los cinco. La revisión independiente de la PR #510 encontró después otros cuatro: uno de gravedad alta (el expediente no decía que la marca había cambiado), dos media y uno baja. Se corrigieron los cuatro. Otros dos revisores en contexto limpio, sobre `2fc7ac6`, no encontraron nada. La sesión de revisión pidió después, sobre ese commit, la prioridad alta, comparar la fila entera también en los ya informados y declarar el límite de la línea.

### Tests que cambian

- `plugin.test.ts`: la lista exacta de rutas suma las dos nuevas. Ningún otro assert de otra tarea cambia.
- `revisionDeUbicaciones.test.ts` (de esta tarea), por la revisión: el pedido de autoridad pasa de `enviados: 1` a `null`, porque el 1 afirmaba una entrega que no consta; el test de los siete tipos los pide con un usuario que ve todas las empresas, porque el de antes no puede ver los partes; y la respuesta suma `noSeMuestran`.
- `revisionDeUbicaciones.test.ts`, por la revisión de la PR #510: el test de los ya informados compara además la fila entera; el test de la transacción única suma la tabla nueva, y el del expediente suma la fila de la corrección y conserva lo que pedía del motivo. Los tests que recorren todas las tablas del esquema (`expediente.test.ts`, `expedienteReservado.test.ts`, `exportacion.test.ts` y los del worker) toman la tabla nueva sin cambiar ningún assert.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** quien puede escribir sucesos en toda la línea ve cuáles quedaron marcados «fuera de la concesión» porque la red se cargó después, y los corrige con un motivo. Antes de confirmar ve en qué documentos presentados figura cada uno, con dos salvedades: no dice los estados de situación emitidos, que pueden llevarlo, y le avisa qué tipos no puede ver por su rol o su alcance. De los pedidos de una autoridad dice cuántos hubo, no si se entregaron. Tampoco cuenta los anteriores a la migración 0033, que quedaron solo en la auditoría. Cada corrección queda en una tabla nueva y sale en el expediente, con el valor anterior, el nuevo y la fecha. La aplicación (`crm_app`) recibe un permiso nuevo en la base: leer y agregar en `correcciones_de_ubicacion`, sin cambiar ni borrar. Un cambio hecho por `PATCH /sucesos/:id` no deja fila en el expediente. Nada se corrige solo.
- **Por qué es sensible:** la marca sale en el expediente que se entrega a una autoridad y en la exportación completa. Uno que se pida después de corregir no dice lo mismo que uno entregado antes: lleva la corrección y su fecha, y el motivo solo si se pide con los datos reservados.
- **Qué mirar:** La sesión de revisión ya aceptó, en la PR #510, que se corrija un suceso informado y que uno cerrado quede con la marca vieja, que es decisión nuestra y no de un artículo. ¿Alcanza con lo que el expediente sin datos reservados dice de la corrección (valor anterior, nuevo y fecha), sin el motivo? El id del usuario que corrigió sale igual, en la fila de `textos_de_la_auditoria`, como en los demás textos del suceso. ¿Alcanzan las salvedades de la vista previa? Los bienes afectados de un daño guardan su propia marca y no se corrigen.
- **Si está mal:** los estados que se corrigen se cambian en una sola regla. Lo ya corregido no vuelve atrás con esta ruta, pero el valor anterior, quién y cuándo quedan en la auditoría. La tabla de correcciones no se puede cambiar ni borrar: lo que sale en el expediente se ajusta en la exportación, y una fila equivocada queda. Los plazos, los partes, los registros y las comunicaciones no cambian en ningún caso.
