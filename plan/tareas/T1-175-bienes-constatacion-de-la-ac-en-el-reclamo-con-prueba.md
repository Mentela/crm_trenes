---
id: T1-175
titulo: Bienes: el escudo del 9.6.7 en el reclamo solo con el acta de constatación de la AC adjunta con huella
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-77, T1-135, T1-182, T1-167]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Que el escudo del contrato 9.6.7 (REQ-BIE-007) no quede en manos de quien se beneficia de él, con la opción A + D del [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) (Aceptada por delegación de Lorenzo, revisar al cierre), sección «Decisión». Hoy (T1-77, integrada en la PR #173) `registrarReclamo` (`src/aplicacion/reclamos.ts`) guarda tal cual el `estadoConstatado` del pedido, y lo cargan el concesionario, un subcontratista del ramal o un operador (todos con escritura sobre el bien; `cnrt` es solo lectura). Si el estado constatado es igual al del maestro (o mejor) y el maestro no muestra deterioro, `calificarReclamo` (`src/dominio/lineaDeBase.ts`) da `no_sancionable` sin ningún acta, y la fila solo guarda `registrado_por`.

## Criterio de aceptación

- **A:** el reclamo admite adjuntar el acta (o el acuse) de constatación de la AC como evidencia: el PDF se sube con el puerto `Almacen` de `@crm/archivos` (T1-135; `subir` calcula su SHA-256) y el reclamo guarda clave, versión y huella del PDF, la **constancia de quién constató según el acta** (nombre y cargo en la AC, y la fecha de la constatación que figura en el acta) y quién la cargó y cuándo, aparte de quién cargó el reclamo. Nada se llama «firma».
- **El escudo solo con el acta:** `no_sancionable` (contrato 9.6.7) exige el acta de constatación adjunta con su huella. Sin ella el reclamo queda `pendiente_de_constatacion` aunque traiga `estadoConstatado` (contrato 9.6.7; anexo IV 5, regla general), y eso vale también cuando el estado constatado lo carga un rol del concesionario (concesionario, subcontratista u operador). Tests con REQ-BIE-007 en el título, uno por rol: un concesionario, un subcontratista del ramal y un operador cargan un reclamo con el estado constatado igual al del maestro, sin deterioro y sin acta, y la calificación es `pendiente_de_constatacion`; con el acta adjunta y la confirmación de otra persona (ver «Separación de funciones»), `no_sancionable` con la cita del 9.6.7. Los reclamos ya cargados sin acta quedan `pendiente_de_constatacion` (la migración no inventa actas).
- **Huella única por reclamo:** la huella del PDF del acta de constatación no se repite entre reclamos (índice único en la base). Adjuntar a otro reclamo un acta con la misma huella da 409 y no se guarda nada; se comprueba con la huella calculada del contenido recibido antes de subirlo, así el almacén no recibe el duplicado. Test con REQ-BIE-007 en el título.
- **El estado constatado va con el acta:** el estado constatado que cuenta para la calificación se carga en el mismo paso que el acta (el que figura en ella), y los dos se guardan en la misma transacción: no se adjunta el acta sin el estado (422) ni se carga ese estado después. Un `estadoConstatado` que llegue sin acta no cuenta para la calificación, como dice el criterio anterior. Test con REQ-BIE-007 en el título.
- **Separación de funciones:** el escudo lo confirma, en un paso propio, una persona distinta de quien cargó el acta; el reclamo guarda quién confirmó y cuándo. Si confirma quien cargó el acta, 403 y no cambia nada. Hasta la confirmación el reclamo queda `pendiente_de_constatacion`, aunque tenga el acta adjunta. Tests con REQ-BIE-007 en el título: la autoconfirmación da 403 y deja el reclamo pendiente; la confirmación de otro usuario lo pasa a `no_sancionable`.
- **Autorización y archivo en los pasos nuevos** (adjuntar el acta de constatación, confirmar el escudo y, si se registra, la comunicación fehaciente con su constancia), antes de subir nada al almacén (lo que entra en COMPLIANCE no se puede borrar):
  - El reclamo se busca con la empresa del usuario (nunca la del cuerpo del pedido) y se llama `exigir(usuario, "escribir", recurso)` de `@crm/identidad` (`plataforma/identidad/src/permisos.ts`) con la empresa, la línea y el ramal del reclamo. Un id de un reclamo de otra empresa da 404 y no sube nada; `cnrt` da 403 (solo lectura).
  - Solo PDF: el módulo comprueba `application/pdf` antes de `subir`, porque el almacén acepta también JPEG y PNG (`TIPOS` en `plataforma/archivos/src/validacion.ts`); otro tipo da 415. Tope de tamaño: el de las cargas de bienes, `tamanoMaximoDeArchivo` del módulo, que la API toma de `configuracion.archivos.tamanoMaximo` (`ARCHIVOS_TAMANO_MAXIMO_MB`, 50 MB por omisión, `plataforma/archivos/src/configuracion.ts`; `plan/decisiones.md`, 2026-12-01, «Tamaño máximo de las cargas de bienes y sucesos», que lo suma T1-135); si lo supera, 413 sin subir.
  - Tests con REQ-BIE-007 en el título, para cada paso: otra empresa da 404 y el almacén no recibe nada, `cnrt` da 403, un archivo que no es PDF da 415 y uno que supera el tope da 413.
- **D:** la huella del acta de constatación se encadena en la auditoría (`auditar`, en la misma transacción) y el reclamo guarda la secuencia y la huella de ese registro; la verificación (nueva o la lectura del reclamo) lee el PDF con `almacen.leer` y lo compara con el registro encadenado, comprobado con la operación de T1-182. Si la huella se comunica a la CNRT por medio fehaciente (contrato 34.3), el envío se registra con su constancia, como en T1-167.
- La respuesta de la calificación dice en qué se apoya la constatación (acta adjunta con su huella, o «sin acta de constatación») y no afirma una constatación que el sistema no comprobó: quién constató lo verifica una persona mirando el PDF.
- La constatación y su acta no se editan ni se borran después de cargadas (como hoy el estado constatado: 422 `reclamo-inmutable`). Un reclamo sin acta puede recibirla después, una sola vez. El test lo deja explícito: agregar el acta a un reclamo que no la tenía se acepta una vez, y un segundo intento, o cambiar o borrar la que ya está, da 422 `reclamo-inmutable`.
- Los tests nombran REQ-BIE-007 en el título. El test existente «un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro queda no sancionable con la cita del 9.6.7» (`http/reclamos.test.ts` y `dominio/lineaDeBase.test.ts`) cambia porque cambió el requisito por el ADR 0017: pasa a adjuntar el acta de constatación con el estado constatado y a confirmarla con otro usuario para esperar `no_sancionable` (más exigente, no más débil) y la PR lo explica. Ningún otro test se afloja.

## Fuentes

- [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md), extensión de la constatación y Decisión A + D; `plan/decisiones.md` (reclamo de la AC sin estado constatado, opción A; «Aceptadas por delegación»).
- Código en `origin/desarrollo`: `modulos/bienes/src/aplicacion/reclamos.ts` (`registrarReclamo`, `editarReclamo`), `src/dominio/lineaDeBase.ts` (`calificarReclamo`, `CALIFICACIONES_DE_RECLAMO`), `plataforma/identidad/src/permisos.ts` (`ROLES`: concesionario, subcontratista y operador con todas las acciones, `cnrt` solo lectura).
- Contrato 9.6.7 y 34.3; anexo IV 5 (regla general); técnico 26.2.6; circular 5, consultas 121 a 125; técnico 10.2 y REQ-PLA-006 (la CNRT ve en solo lectura); [plan/requisitos/BIE.md](../requisitos/BIE.md).

## Notas

- Creada por T1-174 (2026-12-01); bloqueada por el ADR 0017 hasta T1-181, que la pasó a `lista` con los criterios de A + D.
- `requiere_humano: true`: depende de humanas (T1-135, T1-167, T1-182) y la calificación decide si un reclamo de la AC es sancionable (efecto legal).
- Depende de T1-167 porque las dos tocan las migraciones de bienes y la mecánica del acta (subir el PDF, encadenar, verificar) la deja T1-167; esta la reusa.
- Huella única, estado constatado con el acta y separación de funciones: revisión de la PR #200 (2026-12-01, por delegación; `plan/decisiones.md`, «Aceptadas por delegación»).
- `cnrt` sigue de solo lectura: la opción C (cuenta de la AC) quedó descartada por ahora.
