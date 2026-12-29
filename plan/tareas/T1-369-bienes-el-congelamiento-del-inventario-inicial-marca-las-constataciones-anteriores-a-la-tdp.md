---
id: T1-369
titulo: Bienes: el congelamiento del inventario inicial marca «anterior a la TdP», sin escudo y para revisión, las constataciones ya adjuntas con fecha anterior a la TdP que pasa a regir
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-318]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Hallazgo preexistente del revisor de seguridad de la PR #404 ([T1-318](T1-318-bienes-la-fecha-del-acta-de-constatacion-se-compara-con-la-tdp-de-la-linea-del-reclamo.md)). La decisión es por delegación de la sesión de revisión, 2026-12-21 (`plan/decisiones.md`, «Aceptadas por delegación»). Tiene efecto legal: contrato 9.6.7 y 5.4.2, [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md).

Los números de línea son de `origin/tarea/T1-318`.

**El problema.** La regla de T1-318 mide el acta de constatación contra la TdP que rige para el bien: `tdpQueRige`, en `modulos/bienes/src/dominio/constatacion.ts:55`, toma la más tardía entre la TdP de la línea del reclamo y la de la línea de base del bien. Esa regla rige solo al **adjuntar** el acta (`limitesDe`, `src/aplicacion/constatacionDelReclamo.ts:121-127`, en las comprobaciones de las líneas 302 y 325). Pero:

- `validarActa` (`src/dominio/lineaDeBase.ts:51-58`) solo rechaza un Acta de TdP con fecha futura;
- `congelarInventarioInicial` (`src/aplicacion/inventarioInicial.ts:242-354`) no mira las constataciones ya adjuntas.

Entonces se puede adjuntar un acta del 2027-03-05 y después congelar el inventario de esa empresa y línea con TdP del 2027-03-10. El acta, inmutable (`constancia_inmutable` sobre `bienes.constataciones_de_reclamo`, `db/migraciones/0010-constatacion-del-reclamo.sql:128-129`), queda anterior a la TdP que rige.

**Cuándo importa para el escudo.** Si la TdP que rige es la de la línea de base del bien, un reclamo anterior a ella ya cae fuera de la línea de base (`dentroDeLaLineaDeBase`, `lineaDeBase.ts:94-99`) y no tiene escudo. El escudo sí se da por error cuando la TdP que rige es la de **la línea del reclamo**: un bien con línea de base anterior en otra línea (como el caso 2 de T1-318) con un reclamo dentro de esa línea de base. `calificarReclamo` (`lineaDeBase.ts:188`, llamado desde `src/aplicacion/reclamos.ts:270-281` con el `respaldo` del acta) lo calificaría `no_sancionable` con un acta anterior a la TdP que rige.

**La decisión.** El congelamiento **no** se rechaza: el contrato 5.4.2 pide el inventario firmado con el Acta de TdP, que no puede quedar trabado por actas previas. En la **misma transacción** del congelamiento, con el candado que ya toma (`candadoDelInforme`, `inventarioInicial.ts:253-254`) y el de las constataciones de la empresa (ver «El candado de la segunda lectura»), se marcan «anterior a la TdP» las constataciones con `fecha_de_constatacion` anterior a la TdP que pasa a regir para su bien. Cuentan:

- las de reclamos de esa empresa y esa línea;
- las de bienes del contenido que se congela, si su línea de base (`lineaDeBaseEnSql`, `inventarioInicial.ts:536`) pasa a ser este inventario, sea cual sea la línea del reclamo y aunque el bien no tuviera línea de base previa.

Una constatación marcada pierde el escudo del 9.6.7 (`calificarReclamo` no la cuenta) y queda para revisión. «Para revisión» es solo visibilidad: la marca se muestra en la lectura del reclamo y en la respuesta del congelamiento. Esta tarea no trae un flujo para resolverla ni para levantarla, y la marca no cambia después. La marca se audita en la misma transacción, con la lista completa, y se publica en el outbox con la calificación nueva. La respuesta del congelamiento da el total de marcadas y lista solo las que quien congela puede leer. **Validar con el asesor.**

## Criterio de aceptación

- **Dónde se guarda la marca.** `constataciones_de_reclamo` no admite `UPDATE` (`constancia_inmutable`), así que la marca no es una columna de esa tabla. Va en una tabla propia del esquema `bienes`, en una migración nueva, la siguiente libre (hoy `0017-…`; la última es `0016-tope-de-la-verificacion-del-inventario.sql`). Por ejemplo, `constataciones_anteriores_a_la_tdp`, con:
  - la constatación;
  - el inventario inicial que la marcó;
  - la fecha de la TdP que rige;
  - quién y cuándo;
  - la secuencia y la huella del registro de auditoría.

  La tabla lleva los triggers de inalterabilidad (`rechazar_borrado`, `rechazar_truncate`, `constancia_inmutable`) y una marca por constatación. Si la tarea elige otra forma, la PR explica por qué no toca la inmutabilidad del acta.
- **El congelamiento marca en su transacción.** `congelarInventarioInicial`, después de tomar `candadoDelInforme` y el candado exclusivo de las constataciones de la empresa, y antes de confirmar, calcula para cada constatación alcanzada la TdP que pasa a regir. Usa `tdpQueRige` con la TdP de la línea del reclamo y la `fechaDelActa` de la línea de base del bien, contando el inventario que se está congelando. Marca las de `fecha_de_constatacion` anterior a esa TdP, con el mismo límite inclusivo que `faltaPorFechaAnterior` (`constatacion.ts:73-92`): un acta de la fecha de la TdP no se marca. Cada fila cita el contrato 9.6.7 y 5.4.2.
- **Sin escudo.** `calificarReclamo` no cuenta como respaldo un acta marcada: el reclamo no queda `no_sancionable` por ella. El detalle dice que el acta es anterior al Acta de TdP que rige y que está para revisión. `apoyoDeLaConstatacion` (o lo que exponga la lectura del reclamo) muestra la marca con la fecha de la TdP.
- **Auditada en la misma transacción.** La marca se audita con `auditar`, como el resto, con la lista completa de marcadas (también las que quien congela no puede leer):
  - en el registro `congelar`, sumando las constataciones marcadas;
  - o con un registro propio por marca, en la misma transacción.

  Si se suma al `despues` del registro `congelar`, la verificación del inventario (`verificarInventarioInicial`, T1-216: compara la fila con el registro del congelamiento) sigue dando `integro: true` para un inventario sin alterar, con test.
- **Publicada en el outbox, en la misma transacción** (arquitectura: toda escritura audita y publica su evento; `docs/arquitectura.md`, ADR 0003). Un evento nuevo en `EVENTOS_DE_BIENES` (`src/contratos.ts:36`), por ejemplo `constatacionAnteriorALaTdpMarcada: { tipo: "bienes.constatacion-anterior-a-la-tdp-marcada", version: 1 }`, con su tipo `Datos…` y `Evento<…>` junto a los de reclamos. Se publica con `publicar(trx, { ...EVENTOS_DE_BIENES.…, datos })` de `@crm/eventos`, como `inventarioInicialCongelado` (`inventarioInicial.ts:351`) y `reclamoModificado` (`reclamos.ts:581`). Va uno por constatación marcada, después de `auditar` y antes de confirmar. Los datos: constatación, reclamo, bien, empresa, línea y ramal del reclamo, inventario que marca, fecha del acta y de la TdP que rige, y la **calificación nueva** del reclamo (`calificarReclamo` sin el escudo de esa acta). No van datos personales (`RESERVADOS_DE_BIENES` sigue vacío). Test `REQ-BIE-007`: después del congelamiento que marca, `eventos.outbox` tiene un evento por marca con la calificación nueva (como lee el outbox `conciliacionDeFotos.test.ts:186`), y uno que no marca nada no publica ninguno. La calificación se calcula una vez por reclamo, después de aplicar todas las marcas de ese congelamiento, y ese mismo valor va en cada evento del reclamo.
- **En la respuesta, solo lo que quien congela puede leer** (seguridad, revisión de la #405). La respuesta de `POST /bienes/inventarios-iniciales` trae el **total** de constataciones marcadas y la **lista** (id, reclamo y fecha) solo de las de reclamos que el usuario puede leer. El filtro es el mismo alcance que usa la lectura de reclamos: `alcanceDeLectura(usuario)` (`src/aplicacion/comun.ts:73-74`, que envuelve `condicionDeAlcance(filtroDeAlcance(usuario, "leer"), …)` sobre empresa, línea y ramal), aplicado al reclamo como en `listarReclamos` (`reclamos.ts:606`, `.where(alcanceDeLectura(usuario).enAlias("r"))`). Total 0 y lista vacía si no hay. La auditoría guarda la lista completa. El OpenAPI de esa respuesta (la ruta empieza en `src/http/index.ts:720`; el esquema de la respuesta está a continuación) documenta el total, la lista y que la lista se filtra por alcance. Ningún dato personal. Test `REQ-BIE-007`: un reclamo fuera del alcance de quien congela (por ejemplo, de un ramal que no lee) con un acta que se marca cuenta en el total, no aparece en la lista y sí figura en el registro de auditoría.
- **El candado de la segunda lectura, y el hueco del bien sin línea de base previa** (absorbe la fila de la sección e de `plan/handoff-cierre.md` que agrega la #404; revisión de la #405). La segunda comprobación de `adjuntarActaDeConstatacion` (`constatacionDelReclamo.ts:325`, con la fila del reclamo tomada) lee la TdP sin candado frente a `congelarInventarioInicial`. Un congelamiento concurrente que todavía no confirmó puede quedar fuera de la comprobación y aceptarse un acta anterior a esa TdP. Hay dos casos:
  - **El reclamo es de la línea que se congela.** La segunda lectura no espera al congelamiento que todavía no confirmó y acepta el acta.
  - **El bien está en el contenido, sin línea de base previa, y el reclamo es de otra línea.** Por ejemplo, el bien estaba en el informe cerrado de la línea A y el reclamo es de la línea B. La segunda lectura de `limitesDe` no ve ni la TdP de B (no hay) ni la línea de base del bien (el inventario de A no confirmó), y acepta el acta. Un candado por línea no lo cerraría: el de la línea del reclamo (B) no choca con el del congelamiento (A). Y la búsqueda del congelamiento sola tampoco: corre en `read committed`, y un acta que confirma después de la búsqueda y antes del `commit` del congelamiento queda aceptada y sin marca. No da escudo indebido (el reclamo queda fuera de la línea de base), pero la marca tiene que ser completa.

  **Se cierran los dos con un único mecanismo: un candado por empresa más la búsqueda ampliada.** No hay candado por línea: no alcanzaría, porque la línea del reclamo y la del inventario pueden ser distintas. Se usa un candado de transacción de las constataciones de la empresa (`pg_advisory_xact_lock` sobre una clave propia de bienes, empresa):
  - el congelamiento lo toma **exclusivo**, después de `candadoDelInforme` y antes de buscar qué marcar;
  - `adjuntarActaDeConstatacion` lo toma **compartido** en la transacción, antes de tomar la fila del reclamo y de la segunda lectura de `limitesDe`, así `actual.evaluacion` se lee después del candado.

  Las actas de una empresa siguen en paralelo entre sí, y un congelamiento (raro y corto) las espera. No hay ciclo: el congelamiento no toma filas de reclamos. El orden fijo de candados (informe, empresa, fila del reclamo) queda escrito en el comentario y en `SPEC.md`, y la PR comprueba que ninguna ruta de bienes toma `candadoDelInforme` después del candado de la empresa o de la fila de un reclamo. La búsqueda del congelamiento cubre las constataciones de reclamos de la línea y las de **todos** los bienes del contenido, con o sin línea de base previa y sea cual sea la línea del reclamo. Así queda una de dos:
  - o el acta confirmó antes y el congelamiento la ve y la marca;
  - o el congelamiento confirmó antes y la segunda lectura ve la TdP o la nueva línea de base del bien y da 422.

  La tarea escribe el candado en el comentario y en `SPEC.md`. Si elige otro mecanismo, la PR muestra que cubre los dos casos.

  **Tests con barrera** (sin esperas por tiempo, como pide [T1-363](T1-363-bienes-la-espera-de-la-cabeza-de-auditoria-da-503-la-huella-del-almacen-en-el-intento-y-tests-con-barrera.md)), con `REQ-BIE-007` en el título. Un congelamiento tiene el candado sin confirmar y a la vez se adjunta un acta anterior a su TdP. Nunca terminan con el acta aceptada y sin marca:
  - con un reclamo de la línea que se congela;
  - con un bien del contenido sin línea de base previa y un reclamo de otra línea.
- **Tests nuevos** con `REQ-BIE-007` en el título, por HTTP contra PostgreSQL real, en `src/http/constatacionDelReclamo.test.ts` o en uno nuevo del módulo:
  - **Se marca.** Acta adjunta y confirmada antes; congelamiento después con una TdP posterior a ella, en el caso en que el escudo se daría: un bien con línea de base anterior en otra línea y un reclamo dentro de ella. Resultado: la constatación queda marcada, el reclamo no es `no_sancionable` (sin la marca lo sería), el registro de auditoría la nombra y la respuesta del congelamiento la lista.
  - **Bien del contenido.** Un bien del contenido que se congela, con un acta adjunta antes de la TdP: queda marcada y listada (aunque la calificación ya no le daba escudo). También si el bien no tenía línea de base previa y el reclamo es de otra línea.
  - **No se marca.** Un acta en la fecha de la TdP o posterior; una de otra empresa; una de otra línea cuyo bien no está en el contenido.
- **Tests existentes.** No cambian de título ni de asserts, en especial los de T1-253, T1-313 y T1-318 en `constatacionDelReclamo.test.ts` y los del congelamiento y la verificación del inventario. Si alguno cambia, la PR lo explica: es humana.
- **«Para revisión» es solo visibilidad.** No hay estado de revisión, endpoint para resolverla ni forma de levantar la marca: la tabla es inalterable y la marca es el estado final en esta tarea. La ve quien puede leer el reclamo, en su lectura (`apoyoDeLaConstatacion` o lo que la exponga, con la fecha de la TdP y el texto «anterior al Acta de TdP que rige, para revisión»), y quien congela, en la respuesta del congelamiento (el total y solo las que puede leer). Test: la lectura del reclamo de una constatación marcada muestra la marca y su fecha de TdP; la de una sin marcar, no. Si hace falta un flujo de resolución (quién revisa, cómo se levanta, qué estado queda), se abre otra tarea con decisión humana.
- `modulos/bienes/SPEC.md` (congelar, constatación y escudo) describe la marca, quién la ve (lectura del reclamo; en la respuesta del congelamiento, el total y solo las legibles), el evento, el candado por empresa y que «para revisión» es solo visibilidad, sin flujo de resolución. `pnpm verificar` en verde.

## Fuentes

- Revisor de seguridad de la PR #404 (T1-318), hallazgo preexistente. Decisión por delegación de la sesión de revisión, 2026-12-21: `plan/decisiones.md`, fila del 2026-12-21 «Constatación adjunta antes del congelamiento con fecha anterior a la TdP».
- Contrato 9.6.7 y 5.4.2; anexo IV 7; REQ-BIE-006 y REQ-BIE-007; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md).
- [T1-318](T1-318-bienes-la-fecha-del-acta-de-constatacion-se-compara-con-la-tdp-de-la-linea-del-reclamo.md) (regla de la TdP más tardía) y [T1-253](T1-253-bienes-la-fecha-del-acta-de-constatacion-no-es-anterior-al-reclamo-ni-a-la-tdp.md).

## Notas

- Creada el 2026-12-21 por [T1-370](T1-370-plan-seguimientos-de-la-391-la-402-y-la-404.md).
- **No se toma antes de integrar la #404**: `tdpQueRige`, `fechaDeLaTdpDeLaLinea` y la regla de la más tardía solo existen en su rama.
- **Humana:** cambia el escudo del 9.6.7 y lo que deja el congelamiento del Acta de TdP, con efecto legal (ADR 0017).
- **Absorbe** la fila de la sección e de `plan/handoff-cierre.md` sobre el candado de la segunda lectura (`limitesDe`), que agrega la #404 en su rama. Cuando la #404 se integre, la próxima PR de plan la marca «la absorbe T1-369».
- **Ajustes de la revisión de la #405** (sesión de revisión, 2026-12-21, por delegación):
  - la respuesta del congelamiento lista solo las marcadas legibles por el usuario, más el total; la auditoría guarda la lista completa;
  - la marca es completa también para un bien del contenido sin línea de base previa con un reclamo de otra línea: candado por empresa y búsqueda ampliada, con test de barrera;
  - un evento de outbox por marca, con la calificación nueva, en la misma transacción.
- Un flujo para revisar y resolver las constataciones marcadas queda fuera: si el asesor lo pide, otra tarea.
- Interpretación a validar con el asesor (`plan/handoff-cierre.md`, sección b, «Firma, actas y escudo del 9.6.7»).
- Si al tomarla los nombres son otros en `desarrollo`, valen los que haya.

### Qué se hizo (2026-12-29)

- **Dónde está:** `src/aplicacion/constatacionesAnterioresALaTdp.ts` (la marca), que llama `confirmarCongelamiento`; el candado y su orden, en `candadoDeLasConstataciones.ts`; el escudo, en `calificarReclamo`; la lectura, en `reclamos.ts`.
- **Migración `0027-constataciones-anteriores-a-la-tdp.sql`:** una tabla, sus triggers y los permisos de `crm_app` (leer y agregar; `crm_worker` hereda lo mismo por el ADR 0018). No toca ninguna fila. La base solo admite un acta anterior a la TdP y de la empresa del inventario. **La `0026` es de la PR #589 (T1-565): esta PR se integra después de ella o se renumera.**
- **Un registro de auditoría por marca**, sobre el reclamo. El registro del congelamiento no cambia, y con él la verificación del inventario tampoco.
- **Un acta marcada sigue contando para marcar un deterioro**, como una sin confirmar: solo deja de dar el escudo. Quitarla entera habría borrado un deterioro ya declarado (revisión de la PR #248). La sesión de revisión lo aprobó.
- **La `0027` se aplica con la API parada**, como la `0025`: un proceso viejo que quede vivo entre migrar y reiniciar congelaría sin marcar.

### La marca vale mientras el acta sea anterior (hallazgo de la sesión de revisión, PR #618)

Un bien estaba en los informes de las líneas A y B, con un reclamo de B del 06/03 y su acta del 08/03 confirmada. Congelar primero A (TdP 10/03) marcaba el acta. Congelar después B (TdP 05/03) hacía regir la del 05/03, pero el reclamo quedaba pendiente para siempre y el detalle decía «la TdP que rige (10/03)». Al revés, el mismo reclamo era `no_sancionable`.

- **El arreglo:** la fila de la marca sigue inalterable, como registro de lo que pasó. Al leer, vale solo si el acta sigue siendo anterior a la TdP que rige, y se muestra con la fecha de esa TdP. Es una función de dominio (`tdpDeLaMarcaVigente`) que se aplica en la única lectura del reclamo (`reclamoDe`): la usan la calificación, el apoyo, los textos, el listado, la auditoría y los eventos. La fecha de la TdP de la línea sale de la misma subconsulta para leer, para marcar y para adjuntar.
- **Esto cambia el criterio de aceptación**, que decía «la marca no cambia después» y «la marca es el estado final». Lo pidió la sesión de revisión. No cambia la fila; cambia cuándo vale.
- **No se marca de más ni dos veces:** si otro inventario ya congelado hace regir una TdP que no es posterior al acta, congelar no la marca. Si un congelamiento posterior vuelve a encontrar un acta ya marcada, no falla ni la repite.

**Para decidir con la revisión: congelar no publica la calificación que cambia.** Hoy, cuando un congelamiento le da o le cambia la línea de base a un reclamo, no sale ningún evento ni registro de ese reclamo: solo `bienes.inventario-inicial-congelado`. Ya era así antes de esta tarea y no se agregó ninguno. Con las marcas quedan dos casos en que lo último asentado del reclamo no coincide con la lectura, hasta que se lo edite o se confirme su acta:

1. El segundo congelamiento devuelve el escudo: lo último del reclamo sigue siendo la marca, sin el escudo.
2. Un tercero vuelve a dejar anterior un acta ya marcada: la lectura da la calificación correcta, pero no hay otra marca, ni evento, ni suma en el total de la respuesta. Si entre medio se confirmó o editó, lo último dice `no_sancionable`. Es el caso más delicado, porque quien siga solo los eventos ve un escudo que ya no está.

### Qué cambió desde que se escribió la tarea

- **La ruta.** `POST /bienes/inventarios-iniciales` ya no existe (T1-476 y T1-478): congela otra persona al confirmar el pedido. El total y la lista van en la respuesta de `POST /bienes/pedidos-de-congelamiento/:id/confirmacion`, y los filtra el alcance de quien confirma. `congelarInventarioInicial` es hoy `confirmarCongelamiento` con `guardarInventarioInicial`.
- **El candado de la red** (T1-432): el de las constataciones de la empresa va después del del informe y antes del de la red.
- **El test del alcance:** el criterio daba de ejemplo un ramal que no lee quien congela. Quien congela tiene la línea entera, así que el reclamo fuera de su alcance es de otra línea, sobre un bien del contenido.

### El orden de los candados al adjuntar no es el del criterio

**La sesión de revisión aprobó el orden de hoy.** Corrió el test de T1-313 con los dos: con el del criterio, el pedido espera 30 s y da 409 en vez de 422.

El criterio pide tomar el candado de la empresa antes que la fila del reclamo. Se toma **después**, y el reclamo se vuelve a leer con los dos tomados. Con el orden del criterio se traba el test de T1-313 que congela mientras el pedido espera la fila, y el mismo criterio pide que ese test no cambie: el congelamiento esperaría al pedido, y el pedido, la fila. Lo comprobado:

- Cubre los dos casos, con un test con barrera para cada uno, y también el revés: con el acta subiéndose, el congelamiento espera y la marca.
- No hay ciclo: el congelamiento nunca toma la fila de un reclamo, y la tabla de las marcas no la referencia. `candadoDelInforme` lo toman las observaciones, la conciliación de fotos, el cierre del informe y los pedidos de congelamiento, y ninguno toma después de otro de estos candados.

### Los demás pasos que leen la calificación (revisión de la PR #618)

Un revisor independiente reprodujo un cruce: con el congelamiento hecho y sin confirmar en la base, editar el reclamo respondía, auditaba y publicaba `no_sancionable` después de la marca. La edición calculaba la calificación antes de esperar la auditoría. Ahora toma el mismo candado, compartido, y vuelve a leer el reclamo. Se miraron todos los pasos del reclamo:

| Paso | ¿Se cruza? | Por qué |
| --- | --- | --- |
| Editar | Sí, corregido | Audita y publica la calificación. También si pasa a un bien de la línea que se congela |
| Dar de alta | Sí, corregido | Sin acta nunca hubo escudo, pero asentaba `sin_linea_de_base` después del congelamiento que se la dio |
| Adjuntar el acta | No | Ya tomaba el candado. Un acta recién adjunta está sin confirmar y no da el escudo |
| Confirmar el acta | No | Lee la calificación después de auditar, y congelar también audita antes de guardar: con la cabeza tomada, uno ve lo que dejó el otro. Con test |
| Comunicar la huella | No | No audita, publica ni devuelve la calificación |
| Cambiar o borrar el acta | No | Siempre responde 422 |
| Verificar la constatación | No | No usa la calificación (tampoco comprueba la marca: abajo) |
| Leer y listar | No | Una sola consulta, sin espera en el medio |
| Congelar | No | Lee la calificación con el candado exclusivo y la cabeza de la auditoría tomados |

No hay pasos de resolución, cierre ni restitución de un reclamo, y las fotos no tocan reclamos.

- **Si hay un congelamiento en curso**, el alta y la edición lo esperan hasta 5 s y después dan 409 `reclamo-ocupado`: «Se está congelando un inventario inicial de la empresa». Adjuntar un acta da ahora ese mismo texto; el código no cambia. La sesión de revisión aprobó los 5 s con el 409.
- **Sin ciclo:** el candado va después de la fila del reclamo y del bien, y antes del de la huella y de la auditoría. Congelar no toma filas de reclamos ni de bienes. El orden completo está en `SPEC.md`. Un test junta un acta subiéndose, un congelamiento que la espera y una edición que espera al congelamiento: terminan los tres.

### Asserts existentes que cambian

Ninguno de los que ya estaban en `desarrollo`. Sí uno de esta misma PR: después de congelar una segunda línea con TdP del 11/03, el reclamo ya marcado exigía mostrar `2027-03-10` (la fecha guardada en la marca) y ahora exige `2027-03-11` (la que rige), y además que la fila no haya cambiado.

`registrosAnteriores.test.ts` cambia solo su preparación: corre el código de hoy sobre una base en la `0020`, que no tiene la tabla de las marcas. Crea una vacía mientras verifica y la borra antes de migrar.

### Qué queda afuera

- Lo que se congeló antes de la `0027` no se revisa.
- **La verificación del reclamo (T1-372) no comprueba la marca.** Si alguien con acceso a la base la borrara salteando los triggers, el reclamo recuperaría el escudo del 9.6.7 y `POST /bienes/reclamos/:id/verificacion` seguiría diciendo `integro: true`. El registro `marcar-constatacion-anterior-a-la-tdp` y el evento quedan. **Hay que crear otra tarea:** que la verificación compare la fila de la marca con su registro de auditoría, y que un registro sin su fila no dé íntegro.
- Un cruce parecido, que ya estaba y no es del congelamiento: editar un reclamo con fecha de hoy mientras otra persona cambia el estado de su bien puede asentar la calificación de antes. La lectura siguiente da la correcta. Sale de leer el código, sin reproducir.
- Un reclamo con la marca vigente queda pendiente sin salida: el acta es una sola, no se cambia, y el mismo PDF no se adjunta a otro reclamo de la empresa. La sesión de revisión aprobó llevarle la pregunta al asesor.
- **Tiempos medidos por la sesión de revisión:** con 5.000 bienes, 50 marcas tardan entre 1 y 2 s y 2.000 unos 45 s, con la cabeza de la auditoría tomada y todas las empresas esperando. Con una subida lenta y un congelamiento esperándola, unas 8 altas de reclamos llenan el pool de conexiones y otras rutas dan 500. Están en `SPEC.md`.
- Congelar espera sin tope a las actas que se estén subiendo; cada una tiene su plazo de 15 s. Mientras espera, el alta y la edición de reclamos de esa empresa esperan detrás y pueden dar 409.

### Verificación

Node 24, con PostgreSQL y MinIO:

- Lint, tipos, límites y trazabilidad, en verde. `modulos/bienes`, `apps/api` y `apps/worker` completos, en verde. `pnpm verificar` entero queda para el CI.
- **En rojo antes:** 12 de los primeros 15 tests por HTTP fallaban sin el cambio. De los 6 que agregó la revisión, 5 fallan sin el candado en el alta y la edición; el de la confirmación prueba que ese paso no se cruza. Se sacó cada control por separado (los dos candados, la segunda lectura, la búsqueda por línea y por bien, el filtro por alcance) y falló al menos un test.
- Los archivos de test nuevos y cambiados se corrieron cinco veces.
- **La corrección del orden de congelamiento, en rojo antes:** de los 5 tests por HTTP nuevos fallaban 4; el quinto cuida que una marca que sigue valiendo no cambie. Se agregó otro para las actas sin marcar, y uno de `lock_timeout`, que falla con un 500 si se saca la línea que lo devuelve a su valor. Sin la TdP de la línea, sin la de la línea de base o sin mirar la marca, falla al menos un test.
- La corrección del orden de congelamiento no la leyó todavía un revisor independiente.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Cuando se congela el inventario inicial de una línea, el sistema busca las actas de constatación de la autoridad de control ya cargadas que tienen fecha anterior al Acta de Toma de Posesión que pasa a regir para ese bien, y las marca. Un reclamo con un acta marcada deja de figurar como «no sancionable» y queda pendiente, con el aviso de que el acta es para revisión. Si después se congela otra línea que tiene el mismo bien y pasa a regir una toma de posesión que no es posterior al acta, el aviso deja de mostrarse y el reclamo recupera la protección que le corresponde: el orden en que se congelan las líneas no cambia el resultado. Quien confirma el congelamiento ve cuántas se marcaron y cuáles, de las que puede leer. El congelamiento no se frena. Mientras se congela, cargar o editar un reclamo de la misma empresa espera unos segundos o pide reintentar, para no dejar asentada una calificación vieja. Ninguna comprobación que ya existía cambió.
- **Por qué es sensible:** Decide qué reclamos quedan protegidos de una sanción en los dos primeros años (contrato 9.6.7). Sin esto, un acta anterior a la toma de posesión podía dar esa protección. El registro de la marca queda guardado para siempre, aunque deje de valer.
- **Qué mirar:** ¿Está bien que un acta anterior a la toma de posesión no proteja al concesionario? Es una interpretación, para validar con el asesor. ¿Hace falta una forma de resolver un reclamo marcado? Hoy no hay: queda pendiente y su acta no se reemplaza. ¿Hace falta avisar cuando un congelamiento posterior le devuelve o le vuelve a quitar la protección a un reclamo? Hoy se ve al abrir el reclamo, pero no sale ningún aviso a los demás módulos. Al pasar a producción, ¿se aplicó la migración `0027` con el sistema parado?
- **Si está mal:** Si marca de más, un reclamo que el contrato protege figura como pendiente; el acta, su confirmación y su registro siguen intactos, y se corrige con un cambio en el sistema. Si marca de menos, un reclamo figura protegido sin estarlo.
