---
id: T1-210
titulo: Red ferroviaria: cargar la conformidad de BCyL o de la CNRT a una corrección propuesta del informe inicial
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-71]
requisitos: [REQ-RED-022, REQ-RED-023]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #215 (T1-71, integrada en `91b15b7`), sesión del 2026-12-02, aplicado por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Correcciones del informe inicial de la red: propuesta hasta la conformidad»).

Desde T1-71, una corrección de un dato del pliego que carga el concesionario queda `propuesta` y no mueve la línea de base del contrato 9.6.7 hasta que se registre la conformidad de BCyL o de la CNRT (contrato 6.1.4 a 6.1.6: el informe inicial lo relevan las partes, no lo fija una sola). Hoy no hay cómo registrarla: `correccionesDelInforme` (`src/aplicacion/inventarioDeInicio.ts`) pone `conforme: false` a todas, el listado devuelve `estadoDeLaCorreccion: "propuesta"` siempre y todas salen en `correccionesNoAplicadas` con el motivo `sin-conformidad` (`src/dominio/inventarioDeInicio.ts`, `ESTADOS_DE_LA_CORRECCION` y `MOTIVOS_DE_CORRECCION_NO_APLICADA`).

## Criterio de aceptación

- **Conformidad con el patrón del ADR 0017 (A + D)**, el mismo de las actas con firma de partes (nota del ADR sobre las correcciones del informe inicial):
  - A: la conformidad es un acta o nota de conformidad firmada fuera del sistema por BCyL o por la CNRT, con la huella del contenido de la corrección (o de las correcciones que cubre) impresa antes de firmar. Se sube el PDF a `plataforma/archivos` (puerto `Almacen` de `@crm/archivos`: `subir` calcula y guarda su SHA-256 y bloquea en COMPLIANCE) y el módulo guarda clave, versión y huella del PDF. Lo que se registra es la «constancia de quién dio la conformidad según el acta» (parte, representante y cargo, y quién la cargó y cuándo), nunca una firma.
  - D: la huella se comunica por medio fehaciente (contrato 34.3: carta documento, nota con cargo o correo electrónico) a la CNRT y a las partes, y el envío queda con su constancia (medio, destinatarios, fecha y la constancia subida al almacén con su huella); la huella de la conformidad se encadena en la auditoría (`auditar`, en la misma transacción) y el módulo guarda la secuencia y la huella de ese registro.
- La conformidad va en una tabla nueva, solo de alta (las discrepancias ya son inalterables: `rechazar_edicion`, `rechazar_borrado` y `rechazar_truncate` de `0016-inventario-de-inicio-y-discrepancias.sql`), con su propio trigger de inalterabilidad; una corrección tiene a lo sumo una conformidad (409 si ya la tiene). Solo se da sobre una corrección (no sobre una observación de estado) de la misma línea; una línea sin inventario de inicio, 422 `sin-inventario-de-inicio` como `registrarDiscrepancia`.
- Con la conformidad, la corrección pasa a `conforme`: `correccionesDelInforme` lee el estado de la base (deja de poner `conforme: false` a todas), el listado devuelve `estadoDeLaCorreccion: "conforme"` y `lineaDeBase` la aplica con las reglas que ya tiene (plazo, valor vigente encadenado, dominio del atributo). Una conformidad cargada después del plazo del informe inicial (`finDelInformeInicial`) o después del cierre la decide la tarea con un criterio que cite el contrato 6.1.1 y 6.3.5; si el pliego no lo resuelve, la opción conservadora (no se aplica) y una fila en `plan/decisiones.md`, «Pendientes de revisar».
- Quién la carga: la decide la tarea con `exigir` y un rol que cite su fuente (contrato 7.2.10.2; REQ-PLA-006: `cnrt` es de solo lectura, así que la carga la hace el concesionario con el acta de la otra parte, como en T1-167 y T1-175), y quien cargó la corrección no carga su conformidad (cuatro ojos, como la confirmación del escudo en T1-175).
- `DependenciasDeRedFerroviaria` (`src/http/index.ts`) y el caso de uso suman el `Almacen` opcional: sin almacén, cargar la conformidad responde 503 `almacen-no-configurado`, como en bienes (`modulos/bienes/src/aplicacion/bienes.ts`). Pasarle el almacén al plugin de red desde `apps/api` es otra tarea (de `apps/api`, como T1-136). Las rutas HTTP del inventario de inicio todavía no existen (notas de T1-71): si la tarea no las suma, el caso de uso se prueba en `src/aplicacion/`.
- Evento en el outbox de la conformidad registrada (contrato fijado en `src/contratos.ts` y `SPEC.md`).
- Tests contra PostgreSQL y MinIO reales, con REQ-RED-022 o REQ-RED-023 en el título: la corrección conforme mueve la línea de base y deja de salir en `correccionesNoAplicadas`; dos correcciones conformes del mismo atributo encadenan (`valorCorregidoVigente`); una segunda conformidad, 409; sobre una observación de estado o de otra línea, 422; quien cargó la corrección, 403; sin almacén, 503; el PDF guardado tiene la huella registrada y la huella queda en la auditoría. Ningún test existente se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #215 (T1-71), sesión del 2026-12-02, punto 2 aceptado por delegación.
- REQ-RED-022 y REQ-RED-023; contrato 6.1.1 a 6.1.6, 6.3.5, 9.6.7, 7.2.10.2 y 34.3; ADR 0017 (A + D) y ADR 0002.
- Verificado contra `origin/desarrollo` (`91b15b7`): `modulos/red-ferroviaria/src/aplicacion/inventarioDeInicio.ts` (`correccionesDelInforme`, `registrarDiscrepancia`, `estadoDeLaCorreccion`), `src/dominio/inventarioDeInicio.ts`, `db/migraciones/0016-inventario-de-inicio-y-discrepancias.sql`; `plataforma/archivos/src/almacen.ts`; `modulos/bienes/src/aplicacion/bienes.ts` (el almacén opcional como ejemplo).

## Notas

- Creada por T1-209 (2026-12-02). Humana: la conformidad decide qué correcciones entran en la línea de base del escudo de los dos primeros años (contrato 9.6.7), un dato con efecto legal, y la pidió así la sesión de revisión.
- T1-211 va después de esta (`depende: [T1-71, T1-210]`): toca las mismas migraciones y casos de uso del informe inicial (otras reglas).
- Hecha (2026-12-09). Plan y decisiones:
  - Migración `0017-conformidad-de-las-correcciones.sql`: `conformidades_de_correcciones` (constancia de quién dio la conformidad según el acta, PDF del acta y constancia de envío con clave, versión, SHA-256 y tamaño, comunicación fehaciente con la CNRT y BCyL obligatorios, secuencia y huella del registro de auditoría) y `correcciones_conformes` (clave primaria por corrección: a lo sumo una conformidad). Solo de alta, con `rechazar_edicion`, `rechazar_borrado` y `rechazar_truncate`; un trigger rechaza cubrir una observación de estado o una corrección de otra línea.
  - Un solo paso (A + D juntos): `registrarConformidadDeCorrecciones({ db, almacen?, reloj?, tamanoMaximoDeArchivo? }, usuario, pedido)` en `src/aplicacion/conformidades.ts`. Puede cubrir varias correcciones de la línea. La huella que se imprime en el acta la da `huellaDeLasCorrecciones`, y la carga verifica que la impresa coincida (422). Todo se revisa antes de subir los PDF y otra vez en la transacción, con el candado `informe-inicial` de la línea (el mismo que el cierre y las discrepancias). Listado: `conformidadesDelInformeInicial`.
  - Quién: el rol `concesionario`, con escritura en la línea y los ramales de las correcciones (contrato 6.1.1 y 7.2.10.2; `cnrt` es de solo lectura, REQ-PLA-006), y nunca quien cargó la corrección (403, cuatro ojos como en T1-175). El autor se compara con `usuario:<id>` (y con `<id>`): cuando se sumen las rutas HTTP, el actor de `registrarDiscrepancia` tiene que seguir ese formato.
  - Plazo (contrato 6.1.1 y 6.3.5): la conformidad es parte del informe inicial conjunto; con el cierre registrado o pasados 120 días de la TdP, 422 `fuera-de-termino` (no se registra y por lo tanto no se aplica: opción conservadora, «Interpretación: validar con el asesor»). La fecha de la conformidad no puede ser anterior al último relevamiento que cubre, y `cerrarInformeInicial` rechaza un cierre anterior a la última conformidad.
  - `correccionesDelInforme` y el listado leen el estado de la base (`conforme`/`propuesta`); `lineaDeBase` no cambió.
  - Evento `red-ferroviaria.conformidad-de-correcciones-registrada` v1 (sin representante ni cargo).
  - `DependenciasDeRedFerroviaria` suma `almacen?`; dependencia `@crm/archivos` en el package del módulo (lockfile).
- Pendiente fuera del alcance (regla de un solo módulo y alcance de la PR): pasarle el almacén al plugin de red desde `apps/api` ([T1-259](T1-259-api-pasar-el-almacen-de-archivos-al-plugin-de-red-ferroviaria.md), como T1-136) y las rutas HTTP del informe inicial. El criterio del plazo de la conformidad ya no está pendiente: la misma PR #254 agregó la fila «Conformidad de BCyL o la CNRT cargada tarde…» (422 `fuera-de-termino`, opción conservadora) en `plan/decisiones.md`, sección «Aceptadas por delegación», no en «Pendientes de revisar» (corregido por T1-279, como pedía [T1-258](T1-258-red-ferroviaria-la-carga-de-conformidades-no-espera-el-candado-y-el-intento-rechazado-no-se-pierde.md)).
- Ajustes posteriores de [T1-258](T1-258-red-ferroviaria-la-carga-de-conformidades-no-espera-el-candado-y-el-intento-rechazado-no-se-pierde.md) (PR #291): la carga de conformidades de una línea ya no espera el candado de sesión (`pg_try_advisory_lock`; si otra carga de la línea lo tiene, 409 `carga-en-curso` antes de subir nada), `registrarConformidadDeCorrecciones` exige la conexión raíz (con una transacción del llamador lanza un error de uso) y, si falla la auditoría del intento rechazado, el error del pedido sigue igual y lleva ese fallo en `falloDeLaAuditoria`.
- Revisión: la sesión no tenía herramienta para lanzar subagentes; se hizo con los criterios de `revisor-codigo` y `revisor-seguridad` en la misma sesión (ver la PR).
