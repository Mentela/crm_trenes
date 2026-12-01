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
- **El escudo solo con el acta:** `no_sancionable` (contrato 9.6.7) exige el acta de constatación adjunta con su huella. Sin ella el reclamo queda `pendiente_de_constatacion` aunque traiga `estadoConstatado` (contrato 9.6.7; anexo IV 5, regla general), y eso vale también cuando el estado constatado lo carga un rol del concesionario (concesionario, subcontratista u operador). Tests con REQ-BIE-007 en el título, uno por rol: un concesionario, un subcontratista del ramal y un operador cargan un reclamo con el estado constatado igual al del maestro, sin deterioro y sin acta, y la calificación es `pendiente_de_constatacion`; con el acta adjunta, `no_sancionable` con la cita del 9.6.7. Los reclamos ya cargados sin acta quedan `pendiente_de_constatacion` (la migración no inventa actas).
- **D:** la huella del acta de constatación se encadena en la auditoría (`auditar`, en la misma transacción) y el reclamo guarda la secuencia y la huella de ese registro; la verificación (nueva o la lectura del reclamo) lee el PDF con `almacen.leer` y lo compara con el registro encadenado, comprobado con la operación de T1-182. Si la huella se comunica a la CNRT por medio fehaciente (contrato 34.3), el envío se registra con su constancia, como en T1-167.
- La respuesta de la calificación dice en qué se apoya la constatación (acta adjunta con su huella, o «sin acta de constatación») y no afirma una constatación que el sistema no comprobó: quién constató lo verifica una persona mirando el PDF.
- La constatación y su acta no se editan ni se borran después de cargadas (como hoy el estado constatado: 422 `reclamo-inmutable`). Un reclamo sin acta puede recibirla después, una sola vez. El test lo deja explícito: agregar el acta a un reclamo que no la tenía se acepta una vez, y un segundo intento, o cambiar o borrar la que ya está, da 422 `reclamo-inmutable`.
- Los tests nombran REQ-BIE-007 en el título. El test existente «un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro queda no sancionable con la cita del 9.6.7» (`http/reclamos.test.ts` y `dominio/lineaDeBase.test.ts`) cambia porque cambió el requisito por el ADR 0017: pasa a adjuntar el acta de constatación para esperar `no_sancionable` (más exigente, no más débil) y la PR lo explica. Ningún otro test se afloja.

## Fuentes

- [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md), extensión de la constatación y Decisión A + D; `plan/decisiones.md` (reclamo de la AC sin estado constatado, opción A; «Aceptadas por delegación»).
- Código en `origin/desarrollo`: `modulos/bienes/src/aplicacion/reclamos.ts` (`registrarReclamo`, `editarReclamo`), `src/dominio/lineaDeBase.ts` (`calificarReclamo`, `CALIFICACIONES_DE_RECLAMO`), `plataforma/identidad/src/permisos.ts` (`ROLES`: concesionario, subcontratista y operador con todas las acciones, `cnrt` solo lectura).
- Contrato 9.6.7 y 34.3; anexo IV 5 (regla general); técnico 26.2.6; circular 5, consultas 121 a 125; técnico 10.2 y REQ-PLA-006 (la CNRT ve en solo lectura); [plan/requisitos/BIE.md](../requisitos/BIE.md).

## Notas

- Creada por T1-174 (2026-12-01); bloqueada por el ADR 0017 hasta T1-181, que la pasó a `lista` con los criterios de A + D.
- `requiere_humano: true`: depende de humanas (T1-135, T1-167, T1-182) y la calificación decide si un reclamo de la AC es sancionable (efecto legal).
- Depende de T1-167 porque las dos tocan las migraciones de bienes y la mecánica del acta (subir el PDF, encadenar, verificar) la deja T1-167; esta la reusa.
- `cnrt` sigue de solo lectura: la opción C (cuenta de la AC) quedó descartada por ahora.
