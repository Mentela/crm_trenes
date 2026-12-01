---
id: T1-167
titulo: Bienes: acta del inventario inicial firmada fuera del sistema, con PDF y huella comunicada y encadenada
etapa: 1
modulo: modulos/bienes
estado: lista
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
  - Hasta que se carga el acta firmada, el inventario no da el escudo del contrato 9.6.7: un reclamo sobre sus bienes no sale `no_sancionable` (lectura conservadora del 5.4.2: el inventario es el «firmado por representantes de ambas Partes»).
- **D, la huella anclada fuera de la fila:**
  - Se registra la comunicación de la huella del contenido y de la del PDF por medio fehaciente (contrato 34.3: carta documento, nota con cargo o correo electrónico) a la CNRT, al Concedente y a BCyL: medio, destinatarios, fecha de envío y la constancia de envío o recepción subida al almacén con su huella. Lo registra el propio módulo; no hace falta otro.
  - Al cargar el acta y al registrar la comunicación, la huella del contenido, la del PDF y la de la constancia se encadenan en la auditoría (`auditar`, en la misma transacción) y el inventario guarda la secuencia y la huella de ese registro.
  - La verificación recalcula la huella del contenido, lee el PDF con `almacen.leer` (que verifica su SHA-256) y compara las dos contra el registro encadenado, que comprueba con la operación de T1-182 sin leer el esquema `auditoria`. Responde qué comprobó y contra qué (contenido, PDF, registro de la auditoría, comunicación con su constancia), sin afirmar una firma: quién firmó lo verifica una persona mirando el PDF.
  - Test: se reescriben contenido, huella y constancias de la fila con un rol con permiso de `UPDATE` (saltando los triggers, como el test actual de la verificación) y la verificación da no íntegro porque no coincide con el registro encadenado.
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
- Hermana de T1-175 (la constatación de la AC), que usa la misma mecánica; conviene tomarlas en orden para no pisar las migraciones de bienes.
