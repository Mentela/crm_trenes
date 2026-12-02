# 0017. Firma y huella de las actas con firma de partes

Estado: Aceptada (opción A + D), por delegación de Lorenzo, revisar al cierre · Fecha: 2026-12-01 · Origen: revisión de la PR #173 (T1-77, inventario inicial firmado) · Aplican: T1-167 y T1-175 · Decide: una persona (aceptada por delegación, `plan/decisiones.md`)

## Contexto

El contrato 5.4.2 pide que el Acta de Toma de Posesión vaya acompañada del inventario de la cláusula 6.1, «firmado por representantes de ambas Partes» (hallazgo C-121, `docs/fuentes/hallazgos/03_PBCG_contrato_p139-200.md`: «No dice qué tipo de firma»). REQ-BIE-006 lo traduce en un inventario inicial congelado que es la línea de base de los 2 años del contrato 9.6.7 (REQ-BIE-007): lo que diga ese inventario decide si un reclamo de la Autoridad de Control es sancionable. Hay más actas con firma de partes en el pliego (informe conjunto, constataciones, convenios), y lo que se decida acá les sirve de patrón.

T1-77 (PR #173, todavía abierta) congela el inventario así (`modulos/bienes/src/aplicacion/inventarioInicial.ts` y `src/dominio/huella.ts` en la rama `tarea/T1-77`):

- Calcula la huella SHA-256 del JSON canónico del contenido y la guarda en la misma fila (`bienes.inventarios_iniciales.huella`).
- Las «constancias de firma» de las tres partes (concesionario, Concedente y BCyL) las carga quien congela, en el mismo pedido, y el servidor les pone `huellaFirmada` igual a la huella que acaba de calcular. Ninguna parte firmó nada en el sistema: el servidor fabrica las firmas.
- `POST …/:id/verificacion` recalcula la huella sobre el contenido guardado y la compara con la huella y las firmas de la misma fila. Quien pueda reescribir la fila (un `UPDATE` con un rol con más permisos que `crm_app`, una restauración, un error de migración) reescribe contenido, huella y firmas juntos y la verificación da «coincide». No es independiente.

La revisión de la #173 lo marcó como hallazgo medio. La base ya rechaza cambiar o borrar el inventario con el rol de la app (trigger de inalterabilidad), pero eso no prueba nada ante un tercero.

Lo que dicen las fuentes y acota las opciones:

- El contrato no exige firma digital ni medio electrónico; la exigencia es de contenido, plazo y prueba documental, y el correo electrónico vale como comunicación escrita (34.3) (`docs/fuentes/hallazgos/04_PBCG_contrato_p201-279.md`; `docs/fuentes/sintesis_de_trabajo.md`).
- El pliego no menciona la Ley 25.506 (firma digital y electrónica); la circular 4 (C89) solo la admite, optativa, para la oferta (`docs/fuentes/sintesis_de_trabajo.md`).
- El Concedente y BCyL son organismos externos: no se puede suponer que tengan usuarios en el CRM ni certificados de firma digital.

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. El acta firmada fuera del sistema es la prueba: se sube el PDF del acta firmada (ológrafa o digital, como la firmen las partes) al almacén con versionado y retención (`plataforma/archivos`), se guarda su SHA-256, y la huella del contenido congelado se imprime en el acta antes de firmarla. El sistema deja de llamar «firma» a lo que registra: es la constancia de quién firmó según el acta | Es lo que el contrato pide (firma de representantes, sin tipo); no exige cuentas ni certificados a las otras partes; el acta impresa con la huella ata el papel al contenido | La verificación de la firma es humana (mirar el PDF); el PDF y su huella siguen guardados por el mismo sistema, así que no resuelve solo la independencia; toca `plataforma/archivos` (siempre humano) | Bajo: un archivo por acta |
| B. Firma digital de cada parte (Ley 25.506, certificado de un certificador licenciado) sobre la huella: cada parte firma desde su equipo, el servidor verifica la firma y la cadena y guarda la firma (CMS/CAdES) | Verificación independiente del sistema: cualquiera con el contenido, la firma y el certificado la comprueba; valor probatorio pleno (firma digital) | El pliego no la exige; depende de que el Concedente y BCyL tengan certificados y quieran usarlos; integración compleja (verificación de cadena, revocación, sellos de tiempo); si una parte no firma digitalmente, el acta no se puede congelar | Alto: certificados, revocación, soporte |
| C. Firma electrónica con la cuenta del sistema: cada parte firma en un paso propio con su usuario (OIDC, cargo funcional del ADR 0013, autenticación reciente), y el servidor registra quién, cuándo y sobre qué huella | Usa la identidad que ya existe; cada parte firma por sí, no quien congela; queda auditado | Las otras partes necesitan cuentas en el CRM del concesionario; sigue siendo el servidor quien guarda la prueba (firma electrónica: la validez la tiene que probar quien la invoca); no resuelve la independencia de la huella | Medio: cuentas externas y su ciclo de vida |
| D. Anclar la huella fuera de la fila: sellar la huella con un sello de tiempo de un tercero (RFC 3161) o comunicarla a la CNRT y a las partes por un medio fehaciente (contrato 34.3), y además encadenarla en la auditoría (`plataforma/auditoria`) | La verificación compara contra algo que el sistema no puede reescribir solo; se combina con A, B o C | No resuelve quién firmó; el sello de tiempo es un servicio externo (red, costo, archivo de los sellos); la cadena en la auditoría toca `plataforma/auditoria` (siempre humano) | Bajo a medio según el tercero |

Las opciones no se excluyen: D atiende la independencia de la huella y A, B o C la autoría de la firma. Una combinación posible es A + D (acta firmada como la firmen las partes, con la huella impresa, y la huella comunicada fehacientemente); otra, C + D si las partes aceptan cuentas en el sistema.

## Extensión: la constatación de la AC en el reclamo

Agregada por T1-174 (2026-12-01), desde la rama `tarea/T1-77` (PR #173, todavía abierta). No cambia el estado de este ADR ni recomienda una opción.

El contrato 9.6.7 (REQ-BIE-007) deja fuera de sanción, durante los 2 años desde la TdP, lo que no modifique «las condiciones relevadas en los inventarios de inicio». T1-77 aplica la opción A ya decidida (`plan/decisiones.md`, 2026-12-01): un reclamo sin estado constatado por la AC queda `pendiente_de_constatacion` y no `no_sancionable` (`calificarReclamo` en `modulos/bienes/src/dominio/lineaDeBase.ts`). Pero el escudo sigue al alcance del beneficiario, por cómo se carga la constatación (`registrarReclamo`, `modulos/bienes/src/aplicacion/reclamos.ts`, líneas 213 a 246 de la rama):

- El alta exige poder escribir sobre el bien y toma la empresa del usuario, que tiene que ser la del bien: lo cargan el concesionario, un subcontratista del ramal o un operador con acceso abierto (`ROLES` en `plataforma/identidad/src/permisos.ts`, los tres con todas las acciones). El rol `cnrt` es de solo lectura (`acciones: ["leer"]`): ningún rol de la AC puede escribir un reclamo ni su constatación.
- `estadoConstatado` viaja en el mismo pedido del alta y se guarda tal cual en `bienes.reclamos_de_la_ac.estado_constatado`. La calificación compara el peor entre el estado del maestro y el constatado: si quien carga manda un estado constatado igual al del maestro (o mejor), y el maestro no muestra deterioro, el reclamo sale `no_sancionable` con la cita del 9.6.7. El maestro también lo carga el concesionario.
- No hay acta ni acuse adjunto que respalde el estado constatado, ni registro de quién constató ni cuándo: la fila guarda solo `registrado_por` (quien cargó el reclamo). Que después el estado constatado no se pueda editar (422 `reclamo-inmutable`) no prueba que lo haya constatado la AC.

La constatación es un acta de la AC sobre el estado de un bien: usa la misma mecánica que se elija para las actas con firma de partes. Las opciones de arriba, aplicadas a ella:

| Opción | Cómo queda la constatación | En contra |
| --- | --- | --- |
| A. Acta firmada fuera del sistema | El estado constatado solo cuenta con el acta o el acuse de la AC subido al almacén (PDF, con su SHA-256) y la constancia de quién constató según el acta; sin acta, el reclamo sigue `pendiente_de_constatacion` | La carga la sigue haciendo el concesionario: lo que se verifica es el documento, a mano; toca `plataforma/archivos` (siempre humano) |
| B. Firma digital de la AC | La AC firma digitalmente el estado constatado (o el acta) y el servidor verifica la firma y la cadena antes de calificar | Depende de que la CNRT use certificados para esto; si no firma, el reclamo no sale de `pendiente_de_constatacion` |
| C. Cuenta de la AC en el sistema | Un rol de escritura acotado de la AC (cargo funcional del ADR 0013) carga la constatación en un paso propio; el servidor registra quién y cuándo, y el estado constatado cargado por un rol del concesionario no da `no_sancionable` | Hoy `cnrt` es solo lectura por diseño (REQ-PLA-006: «la CNRT ve en solo lectura»; técnico 10.2): darle escritura, aunque sea acotada, cambia ese criterio; la AC necesita usar el CRM del concesionario |
| D. Anclar fuera de la fila | La huella del reclamo y de su constatación se sella (RFC 3161) o se comunica fehacientemente a la CNRT (contrato 34.3), y se encadena en la auditoría | No dice quién constató: se combina con A, B o C; la cadena toca `plataforma/auditoria` (siempre humano) |

Con cualquier opción, un estado constatado cargado por un rol del concesionario (concesionario, subcontratista u operador) no puede dar `no_sancionable` por sí solo: lo concreta la opción elegida (A + D, ver «Decisión»), en T1-175 (`modulos/bienes`).

## Recomendación

Ninguna al proponerlo: la decidía una persona. La sesión de revisión recomendó A + D (2026-12-01), y con la regla de delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación») esa recomendación se aplica sin esperarlo.

## Decisión

**Aceptada: opción A + D**, por delegación de Lorenzo, revisar al cierre del proyecto (Lorenzo, 2026-12-01, vía la sesión de revisión: «si adr ok, ya te dije que mandale a tus recomendaciones de una y dejalo anotado, cuando terminemos proyecto vemos q onda»). B (firma digital de cada parte) y C (cuenta de cada parte en el sistema) quedan descartadas por ahora: el pliego no las exige y suponen que el Concedente, BCyL y la AC tengan certificados o usuarios en el CRM. T1-77 ya está integrada (PR #173) con las «constancias de firma» que arma el servidor; T1-167 y T1-175 la corrigen.

Para las actas con firma de partes (primero, el inventario inicial del Acta de TdP; contrato 5.4.2 y 6.1):

- **A, autoría:** el acta se firma fuera del sistema, como la firmen las partes (ológrafa o digital), con la huella SHA-256 del contenido congelado impresa en el acta antes de firmarla. Se sube el PDF del acta firmada a `plataforma/archivos` (bloqueo COMPLIANCE; `subir` calcula y guarda su SHA-256 y `leer` lo verifica), y el módulo guarda clave, versión y huella del PDF junto al acta. Lo que el sistema registra se llama **«constancia de quién firmó según el acta»** (parte, representante y cargo que figuran en el PDF, y quién lo cargó y cuándo), nunca «firma»: el servidor no fabrica firmas ni las afirma. Que el PDF diga lo que se cargó y traiga impresa la huella lo verifica una persona mirándolo; el sistema verifica que el PDF guardado es el que se subió.
- **D, independencia de la huella:** la huella del contenido y la del PDF se comunican por medio fehaciente (contrato 34.3: carta documento, nota con cargo o correo electrónico) a la CNRT y a las partes, y el envío queda registrado con su constancia (medio, destinatarios, fecha y la constancia de envío o recepción subida al almacén con su huella). Además, la huella del acta y la de la constancia se encadenan en la auditoría (`auditar`, en la misma transacción) y el módulo guarda la secuencia y la huella de ese registro. La verificación recalcula la huella del contenido y la compara con la del registro encadenado, que tiene que seguir íntegro en la cadena (lo comprueba `plataforma/auditoria`, T1-182), y dice qué comprobó y contra qué; lo que la CNRT y las partes recibieron es el ancla que el sistema no puede reescribir.

Para la constatación de la AC en el reclamo (contrato 9.6.7, REQ-BIE-007):

- El escudo del 9.6.7 (`no_sancionable`) se aplica **solo con el acta de constatación de la AC adjunta como evidencia con huella** (PDF en `plataforma/archivos`, con su SHA-256, la constancia de quién constató según el acta y cuándo, aparte de quién cargó el reclamo). Sin ella, el reclamo queda `pendiente_de_constatacion` aunque traiga `estadoConstatado`, y eso vale también cuando el estado constatado lo carga un rol del concesionario (concesionario, subcontratista u operador), que hoy son los únicos que escriben (`cnrt` sigue de solo lectura: REQ-PLA-006; técnico 10.2).
- El acta adjunta es necesaria pero no suficiente: tres controles la completan sin cambiar A + D (revisión de la PR #200, `plan/decisiones.md`, «Aceptadas por delegación»): la huella del acta es única por reclamo (repetirla en otro da 409); el estado constatado que cuenta es el que se carga en el mismo paso que el acta; y el escudo lo confirma otra persona, distinta de quien cargó el acta. Hasta esa confirmación el reclamo queda `pendiente_de_constatacion` aunque tenga el acta adjunta.
- D igual que en las actas: la huella del acta de constatación se encadena en la auditoría y la verificación la compara contra ese registro; si la huella se comunica a la CNRT, el envío queda con su constancia.

## Consecuencias

- T1-167 (`modulos/bienes`, `lista`) aplica A + D al inventario inicial de T1-77: deja de fabricar firmas, sube el PDF del acta firmada con su huella, registra la constancia de quién firmó según el acta y la comunicación fehaciente de la huella, encadena la huella en la auditoría y verifica contra ese registro. Depende de T1-135 (el almacén en el plugin de bienes) y de T1-182 (`plataforma/auditoria`, humana).
- T1-175 (`modulos/bienes`, `lista`) aplica A + D a la constatación de la AC: sin acta de constatación adjunta con huella, o sin la confirmación de otra persona, `pendiente_de_constatacion`, con huella única por reclamo y el estado constatado cargado con el acta; mismas dependencias que T1-167.
- `plataforma/archivos` no necesita cambios: `subir` ya acepta PDF (`TIPOS`, `tiposPermitidos` por omisión), calcula el SHA-256, bloquea en COMPLIANCE (60 años por omisión) y `leer` verifica la huella. La comunicación fehaciente se registra en el propio módulo que emite el acta (`modulos/bienes` para estas dos), sin un módulo nuevo.
- `plataforma/auditoria` necesita una operación para que un módulo compruebe un registro de la cadena por su secuencia (contenido y huella, y que la cadena hasta él es íntegra, con anclajes opcionales) sin leer el esquema `auditoria`: T1-182 (humana).
- La verificación de quién firmó o constató es humana (mirar el PDF): el sistema no la afirma.
- Las otras actas con firma de partes (informe conjunto, constataciones, convenios) siguen este patrón, cada una en su tarea.
- Nota (2026-12-02, revisión de la PR #215, por delegación de Lorenzo; no cambia el estado ni las opciones de este ADR): el patrón A + D también cubre las correcciones del informe inicial de la red (`modulos/red-ferroviaria`, T1-71; contrato 6.1.4 a 6.1.6). Una corrección de un dato del pliego que carga el concesionario queda «propuesta» y no mueve la línea de base del contrato 9.6.7 hasta que se registra la conformidad de BCyL o de la CNRT: acta o nota de conformidad firmada fuera del sistema, con su PDF y su huella en `plataforma/archivos` (A), y la huella comunicada por medio fehaciente y encadenada en la auditoría (D). La carga de la conformidad es T1-210 (humana).
- Cuándo revisar: al cierre del proyecto (aceptada por delegación); antes, si el Concedente o la CNRT fijan un medio de firma para las actas, si la AC objeta un inventario por la forma de la firma, o si las partes aceptan firma digital o cuentas en el sistema (B o C).
