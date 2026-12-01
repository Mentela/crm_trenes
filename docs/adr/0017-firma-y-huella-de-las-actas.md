# 0017. Firma y huella de las actas con firma de partes

Estado: Propuesta · Fecha: 2026-12-01 · Origen: revisión de la PR #173 (T1-77, inventario inicial firmado) · Bloquea: T1-167 y T1-175 · Decide: una persona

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

- El alta exige poder escribir sobre el bien y toma la empresa del usuario, que tiene que ser la del bien: lo cargan el concesionario o un subcontratista del ramal (`ROLES` en `plataforma/identidad/src/permisos.ts`, los dos con todas las acciones). El rol `cnrt` es de solo lectura (`acciones: ["leer"]`): ningún rol de la AC puede escribir un reclamo ni su constatación.
- `estadoConstatado` viaja en el mismo pedido del alta y se guarda tal cual en `bienes.reclamos_de_la_ac.estado_constatado`. La calificación compara el peor entre el estado del maestro y el constatado: si quien carga manda un estado constatado igual al del maestro (o mejor), y el maestro no muestra deterioro, el reclamo sale `no_sancionable` con la cita del 9.6.7. El maestro también lo carga el concesionario.
- No hay acta ni acuse adjunto que respalde el estado constatado, ni registro de quién constató ni cuándo: la fila guarda solo `registrado_por` (quien cargó el reclamo). Que después el estado constatado no se pueda editar (422 `reclamo-inmutable`) no prueba que lo haya constatado la AC.

La constatación es un acta de la AC sobre el estado de un bien: usa la misma mecánica que se elija para las actas con firma de partes. Las opciones de arriba, aplicadas a ella:

| Opción | Cómo queda la constatación | En contra |
| --- | --- | --- |
| A. Acta firmada fuera del sistema | El estado constatado solo cuenta con el acta o el acuse de la AC subido al almacén (PDF, con su SHA-256) y la constancia de quién constató según el acta; sin acta, el reclamo sigue `pendiente_de_constatacion` | La carga la sigue haciendo el concesionario: lo que se verifica es el documento, a mano; toca `plataforma/archivos` (siempre humano) |
| B. Firma digital de la AC | La AC firma digitalmente el estado constatado (o el acta) y el servidor verifica la firma y la cadena antes de calificar | Depende de que la CNRT use certificados para esto; si no firma, el reclamo no sale de `pendiente_de_constatacion` |
| C. Cuenta de la AC en el sistema | Un rol de escritura acotado de la AC (cargo funcional del ADR 0013) carga la constatación en un paso propio; el servidor registra quién y cuándo, y el estado constatado cargado por un rol del concesionario no da `no_sancionable` | Hoy `cnrt` es solo lectura por diseño (REQ-PLA-006: «la CNRT ve en solo lectura»; técnico 10.2): darle escritura, aunque sea acotada, cambia ese criterio; la AC necesita usar el CRM del concesionario |
| D. Anclar fuera de la fila | La huella del reclamo y de su constatación se sella (RFC 3161) o se comunica fehacientemente a la CNRT (contrato 34.3), y se encadena en la auditoría | No dice quién constató: se combina con A, B o C; la cadena toca `plataforma/auditoria` (siempre humano) |

Con cualquier opción, un estado constatado cargado por un rol del concesionario (concesionario, subcontratista u operador) no puede dar `no_sancionable` por sí solo: lo concreta la opción que se elija, en T1-175 (`modulos/bienes`, bloqueada por este ADR).

## Recomendación

Ninguna todavía: la decide una persona. Para decidir hace falta saber cómo se va a firmar el Acta de TdP real (papel, firma digital o ambas) y si el Concedente y BCyL van a tener usuarios en el CRM. Si la PR #173 se integra antes con la constancia tal como está lo decide la persona que la integra; este ADR solo deja escrito que hoy esa constancia no prueba que las partes hayan firmado.

## Consecuencias

- T1-167 (`modulos/bienes`, bloqueada) aplica la opción que se elija al inventario inicial de T1-77: quién firma, qué se guarda como prueba y cómo se verifica de forma independiente. Vuelve a `lista` cuando este ADR se acepte; si la opción toca `plataforma/archivos` o `plataforma/auditoria`, esas partes van en tareas propias (humanas) y T1-167 depende de ellas.
- T1-175 (`modulos/bienes`, bloqueada) aplica la misma opción a la constatación de la AC en el reclamo de T1-77: quién constató, con qué acta o acuse, y que un estado constatado cargado por el concesionario no dé el escudo del 9.6.7. Vuelve a `lista` cuando este ADR se acepte, con las mismas tareas humanas de plataforma en `depende` si hacen falta.
- Las otras actas con firma de partes (informe conjunto, constataciones, convenios) siguen el patrón que se elija, cada una en su tarea.
- Cuándo revisar: si el Concedente o la CNRT fijan un medio de firma para las actas, o si la AC objeta un inventario por la forma de la firma.
