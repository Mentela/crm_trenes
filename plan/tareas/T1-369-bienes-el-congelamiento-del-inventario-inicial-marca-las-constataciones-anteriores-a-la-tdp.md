---
id: T1-369
titulo: Bienes: el congelamiento del inventario inicial marca «anterior a la TdP», sin escudo y para revisión, las constataciones ya adjuntas con fecha anterior a la TdP que pasa a regir
etapa: 1
modulo: modulos/bienes
estado: lista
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
