---
id: T1-167
titulo: Bienes: acta del inventario inicial firmada fuera del sistema, con PDF y huella comunicada y encadenada
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-77, T1-135, T1-182]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Que el inventario inicial firmado con el Acta de TdP (contrato 5.4.2 y 6.1; REQ-BIE-006) pruebe ante un tercero quién lo firmó según el acta y que no cambió, con la opción A + D del [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) (Aceptada por delegación de Lorenzo, revisar al cierre). Hoy (T1-77, integrada en la PR #173) `congelarInventarioInicial` (`src/aplicacion/inventarioInicial.ts`) recibe las «constancias de firma» de las tres partes en el mismo pedido y les pone `huellaFirmada` igual a la huella que acaba de calcular: el servidor fabrica las firmas. Y `verificarInventarioInicial` recalcula la huella contra la misma fila (`bienes.inventarios_iniciales`): quien reescribe la fila reescribe también la huella y las firmas.

## Criterio de aceptación

- **A, el acta firmada fuera del sistema:**
  - Congelar guarda el contenido y su huella SHA-256 sin firmas: la respuesta da la huella para imprimirla en el acta antes de firmarla (ADR 0017, Decisión).
  - Un paso propio carga el acta firmada: el PDF se sube con el puerto `Almacen` de `@crm/archivos` (lo suma T1-135 al plugin; `subir` calcula su SHA-256 y bloquea en COMPLIANCE) y el inventario guarda clave, versión y huella del PDF. Junto al PDF se registra la **«constancia de quién firmó según el acta»** de cada parte (concesionario, Concedente y BCyL: representante y cargo que figuran en el acta), con quién la cargó y cuándo. Ningún campo, tipo, columna, texto de la API ni de la pantalla la llama «firma» ni dice que la parte firmó en el sistema; se quitan `huellaFirmada` y las «constancias de firma» que arma el servidor.
  - Sin las tres partes en la constancia, o sin el PDF, el acta no se carga (422 con todas las faltas). El acta cargada no se edita ni se borra (trigger de inalterabilidad, como el inventario).
- **D, la huella anclada fuera de la fila:**
  - Se registra la comunicación de la huella del contenido y de la del PDF por medio fehaciente (contrato 34.3: carta documento, nota con cargo o correo electrónico) a la CNRT, al Concedente y a BCyL: medio, destinatarios, fecha de envío y la constancia de envío o recepción subida al almacén con su huella. Lo registra el propio módulo; no hace falta otro.
  - Al cargar el acta y al registrar la comunicación, la huella del contenido, la del PDF y la de la constancia se encadenan en la auditoría (`auditar`, en la misma transacción) y el inventario guarda la secuencia y la huella de ese registro.
  - La verificación recalcula la huella del contenido, lee el PDF con `almacen.leer` (que verifica su SHA-256) y compara las dos contra el registro encadenado, que comprueba con la operación de T1-182 sin leer el esquema `auditoria`. Responde qué comprobó y contra qué (contenido, PDF, registro de la auditoría, comunicación con su constancia), sin afirmar una firma: quién firmó lo verifica una persona mirando el PDF.
  - Test: se reescriben contenido, huella y constancias de la fila con un rol con permiso de `UPDATE` (saltando los triggers, como el test actual de la verificación) y la verificación da no íntegro porque no coincide con el registro encadenado.
- **Autorización y archivo en los pasos nuevos** (cargar el acta firmada y registrar la comunicación fehaciente con su constancia), antes de subir nada al almacén (lo que entra en COMPLIANCE no se puede borrar):
  - El inventario se busca con la empresa del usuario (nunca la del cuerpo del pedido) y se llama `exigir(usuario, "escribir", recurso)` de `@crm/identidad` (`plataforma/identidad/src/permisos.ts`) con la empresa y la línea del inventario. Un id de un inventario de otra empresa da 404 y no sube nada; `cnrt` da 403 (solo lectura).
  - Solo PDF: el módulo comprueba `application/pdf` antes de `subir`, porque el almacén acepta también JPEG y PNG (`TIPOS` en `plataforma/archivos/src/validacion.ts`); otro tipo da 415. Tope de tamaño: el de las cargas de bienes, `tamanoMaximoDeArchivo` del módulo, que la API toma de `configuracion.archivos.tamanoMaximo` (`ARCHIVOS_TAMANO_MAXIMO_MB`, 50 MB por omisión, `plataforma/archivos/src/configuracion.ts`; `plan/decisiones.md`, 2026-12-01, «Tamaño máximo de las cargas de bienes y sucesos», que lo suma T1-135); si lo supera, 413 sin subir.
  - Tests con REQ-BIE-006 en el título, para cada paso: otra empresa da 404 y el almacén no recibe nada, `cnrt` da 403, un archivo que no es PDF da 415 y uno que supera el tope da 413.
- Los tests nombran REQ-BIE-006 en el título. Los tests existentes que esperan firmas en el congelamiento («sin la firma de las tres partes no se congela nada», «… las firmas de las tres partes …», `lineaDeBase.test.ts` «la constancia de firma de las tres partes») cambian porque cambió el requisito por el ADR 0017: se reemplazan por los equivalentes sobre la constancia del acta, igual o más exigentes, y la PR lo explica (CLAUDE.md: los tests no se aflojan).
- La API todavía no le pasa el almacén al plugin de bienes: lo hace T1-136 (`apps/api`). Sin almacén, cargar el acta responde 503, como las fotos de T1-135.

## Fuentes

- [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md), Decisión A + D; revisión de la PR #173 (T1-77), hallazgo medio de la huella y las firmas; `plan/decisiones.md`, «Aceptadas por delegación».
- Contrato 5.4.2 (hallazgo C-121: «No dice qué tipo de firma»), 6.1, 9.6.7 y 34.3; [plan/requisitos/BIE.md](../requisitos/BIE.md).
- Código en `origin/desarrollo`: `modulos/bienes/src/aplicacion/inventarioInicial.ts` (`congelarInventarioInicial`, `verificarInventarioInicial`, `FirmaConstatada`); `plataforma/archivos/src/almacen.ts` (`subir`, `leer`) y `validacion.ts` (`TIPOS` con PDF); `plataforma/auditoria/src/auditar.ts` (`auditar` devuelve secuencia y huella).

## Notas

- Creada por T1-165 (2026-12-01); bloqueada por el ADR 0017 hasta T1-181, que la pasó a `lista` con los criterios de A + D.
- `requiere_humano: true`: depende de humanas (T1-135, T1-182) y el acta tiene efecto legal.
- `plataforma/archivos` no necesita tarea: ya sube PDF con SHA-256 y lo verifica al leer (verificado contra `origin/desarrollo`). `plataforma/auditoria` sí: T1-182.
- El escudo del 9.6.7 no depende de que se cargue el acta del inventario: lo condiciona solo el acta de constatación del reclamo (ADR 0017, T1-175). Revisión de la PR #200 (2026-12-01, por delegación; `plan/decisiones.md`): así no cambia `modulos/bienes/src/http/reclamos.test.ts` (línea 115) por esta tarea.
- Hermana de T1-175 (la constatación de la AC), que usa la misma mecánica; conviene tomarlas en orden para no pisar las migraciones de bienes.
- **Hecha (T1-167, 2026-12-02).** Plan y lo que se hizo:
  1. Dominio: `validarActa` pide solo fecha y referencia; `dominio/actaDelInventario.ts` valida la «constancia de quién firmó según el acta» (parte, representante, cargo y fecha que figuran en el acta; las tres partes) y la comunicación fehaciente (medio del 34.3, destinatarios `cnrt`/`concedente`/`bcyl`, fecha de envío).
  2. Migración `0009-acta-del-inventario-inicial.sql`: quita `inventarios_iniciales.firmas` (no hay datos reales), suma la secuencia y la huella del registro de auditoría del congelamiento, y las tablas `actas_de_inventario_inicial` (una por inventario) y `comunicaciones_de_la_huella`, inalterables (triggers) y de solo `select`/`insert` para `crm_app`. La migración (0009) es la que T1-175 tiene que tomar después: corre antes que la suya.
  3. Aplicación (`aplicacion/actaDelInventario.ts`): `POST /bienes/inventarios-iniciales/:id/acta` y `…/:id/comunicaciones`. Antes de subir nada: inventario buscado con la empresa del usuario y `exigir` escribir (404/403), solo PDF (415), tope `tamanoMaximoDeArchivo` (413), 422 con todas las faltas, 409 si el acta ya está, 503 sin almacén. El congelamiento, la carga y cada comunicación se auditan antes del `insert`, en la misma transacción, y la fila guarda secuencia y huella. Eventos: `bienes.inventario-inicial-congelado` pasa a v2 (sin `partes`; no tiene suscriptores), nuevos `bienes.acta-del-inventario-cargada` y `bienes.huella-del-inventario-comunicada` (SPEC.md).
  4. Verificación: huella recalculada contra la guardada y el registro del congelamiento; PDF y constancias de envío leídos con `almacen.leer`; acta y comunicaciones contra su registro con `comprobarRegistro` (T1-182). Responde `comprobaciones` (qué y contra qué), `actaCargada`, `comunicadaA`, `faltaComunicarA` y `autoria` (quién firmó lo verifica una persona).
  5. Tests cambiados por el ADR 0017, no aflojados: «sin la firma de las tres partes no se congela nada» pasa a «sin la fecha y la referencia del acta…» más «sin las tres partes en la constancia, o sin el PDF, el acta no se carga» (422 con todas las faltas); «…las firmas de las tres partes…» pasa al congelamiento sin firmas y encadenado en la auditoría; la verificación tras reescribir contenido y huella sigue dando `integro: false` (ahora contra el registro del congelamiento); en `lineaDeBase.test.ts` la constancia de las tres partes pasa a `actaDelInventario.test.ts` con la misma exigencia (partes faltantes, repetidas, incompletas, fecha no futura ni anterior al acta). En `db/migraciones.test.ts` el `truncate` del inventario lleva `cascade`, como las demás tablas (ahora lo referencian el acta y la comunicación), y sigue esperando 42501.
- Pendiente para una persona: el criterio de REQ-BIE-006 en `plan/requisitos/BIE.md` todavía dice «las constancias de firma de las tres partes»; esta tarea solo puede tocar la línea `Estado:` (ya estaba `hecho`). Conviene reescribirlo según el ADR 0017.
- Riesgo: `comprobarRegistro` recorre la cadena desde el génesis (o el último anclaje) por cada registro; con una auditoría grande la verificación se vuelve lenta hasta que haya anclajes publicados (T1-182).
- Si la transacción falla después de subir el PDF (p. ej. dos cargas del acta a la vez: la segunda da 409), el PDF queda en el almacén COMPLIANCE con su propia clave y no se registra nada en la base.
- Revisión: esta sesión no tenía herramienta de subagentes; la revisión de `delta4c-dev:revision` la hizo el agente leyendo los roles `revisor-codigo` y `revisor-seguridad` (corrigió que un PDF no leído del almacén contara como coincidente).
