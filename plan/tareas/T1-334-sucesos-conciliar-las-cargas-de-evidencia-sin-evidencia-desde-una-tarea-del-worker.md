---
id: T1-334
titulo: Sucesos: tarea del worker que concilia las cargas de evidencia sin evidencia y marca los archivos huérfanos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-129]
requisitos: [REQ-SUC-010]
requiere_humano: false
---

## Objetivo

Seguimiento de la PR #343 (T1-129, `origin/tarea/T1-129`, `a194b3a`, todavía sin integrar). T1-129 registra la intención de carga en `sucesos.cargas_de_evidencia` antes de subir el archivo (migración `0022-cargas-de-evidencia.sql`, en `tarea/T1-129`) y deja `cargasHuerfanas` (`src/aplicacion/evidencias.ts:412`, en `tarea/T1-129`), que lista las intenciones sin evidencia iniciadas antes de una hora dada, «para quien concilia (por ejemplo, una tarea del worker)». Sus Notas lo dicen: «Tampoco hay todavía una tarea del worker que concilie `cargasHuerfanas`». [T1-136](T1-136-api-almacen-para-bienes-y-sucesos.md) (`apps/api`) solo le pasa el almacén y el tamaño máximo a los plugins: no lo cubre.

Sin conciliación, un archivo que llegó al almacén COMPLIANCE (que no se borra) sin su evidencia queda sin ninguna marca que lo distinga de una subida que no llegó.

## Criterio de aceptación

- **Caso de uso** en `src/aplicacion/` (por ejemplo `conciliarCargasDeEvidencia(deps)`), con el patrón de `conciliarFotosPendientes` de bienes (`modulos/bienes/src/aplicacion/conciliacionDeFotos.ts:286`): toma las cargas sin evidencia más viejas que una antigüedad mínima con su motivo (como `ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS`, `:47`), de a una por transacción y sin que dos corridas tomen la misma (`for update skip locked` o equivalente), en lotes con tope, y consulta el almacén por la clave: si el archivo está, la carga queda **huérfana** (con la versión y la huella encontradas); si no está, **fallida**; si apareció la evidencia, **asentada**; ante un error del almacén, sigue pendiente y se loguea sin contenido. Nunca borra ni pisa nada en el almacén.
- **Dónde queda la marca.** `cargas_de_evidencia` es inalterable (trigger `rechazar_cambio` de la 0022): el resultado va en una tabla nueva (por ejemplo `conciliaciones_de_cargas_de_evidencia`, una fila por carga y estado, inalterable salvo `conservar_hasta`), en una migración con el siguiente número libre al tomar la tarea, con `empresa_id` y `linea` si la exportación lo pide, sumada a las tablas hijas del suceso de `aplicacion/exportacion.ts`. Cada marca se audita (actor `sistema:sucesos.conciliar-cargas-de-evidencia`) en la misma transacción.
- **Tarea del worker exportada**, sin registrarla: `src/worker.ts` exporta el nombre (por ejemplo `CONCILIAR_CARGAS_DE_EVIDENCIA = "sucesos.conciliar-cargas-de-evidencia"`) y una fábrica `crearTareaDeConciliarCargasDeEvidencia({ almacen, reloj? })` como `crearTareaDeConciliarFotos` de bienes (`modulos/bienes/src/worker.ts:97`), que rechaza un almacén sin `consultar`. Registrarla en `apps/worker` es otra tarea (necesita el almacén del worker, [T1-207](T1-207-worker-registrar-la-conciliacion-de-fotos-de-bienes.md), humana).
- **Tests `REQ-SUC-010`** con PostgreSQL y MinIO reales: una carga cuyo archivo subió y la base falló (como el test de T1-129) queda huérfana; una más nueva que la antigüedad no se toca; una sin archivo, fallida; una con evidencia, asentada (o fuera de la lista); un error del almacén la deja pendiente; dos corridas en paralelo no marcan dos veces la misma carga; la fábrica rechaza un almacén sin `consultar`. Y un **test de base** de la tabla nueva con el rol `crm_app` (como los de la 0022): puede insertar y leer, no puede actualizar ni borrar una marca (salvo `conservar_hasta`).
- `SPEC.md` del módulo describe la conciliación y los estados.
- `pnpm verificar` en verde.

## Fuentes

- PR #343 (T1-129), Notas de la tarea en `origin/tarea/T1-129` («Para otra tarea»).
- Técnico 8.3.4 (evidencias del suceso); ADR 0015 y ADR 0017 (almacén COMPLIANCE, nada se borra); el mismo diseño que [T1-217](T1-217-bienes-marca-y-conciliacion-de-los-pdf-huerfanos-del-acta-del-inventario-inicial.md) para bienes.
- Código leído en `origin/tarea/T1-129` (`a194b3a`): `modulos/sucesos/db/migraciones/0022-cargas-de-evidencia.sql` y `src/aplicacion/evidencias.ts` (`registrarEvidencia`, `:254`; `cargasHuerfanas`, `:412`); en `origin/desarrollo` (`60d08e7`): `modulos/sucesos/src/worker.ts`, `modulos/bienes/src/worker.ts`, `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` y [T1-136](T1-136-api-almacen-para-bienes-y-sucesos.md).

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md). T1-136 no lo cubre (solo compone el almacén en la API), así que no se le suma el criterio.
- **Automática:** depende de T1-129 (automática); el caso de uso solo lee el almacén y escribe en el esquema del módulo. Se toma cuando la #343 esté integrada: si cambia la 0022 o `cargasHuerfanas`, se revisan las citas.
- Registrar la tarea en `apps/worker` queda para una tarea de `apps/worker` que depende de esta y de T1-207 (humana, como [T1-218](T1-218-worker-registrar-la-conciliacion-de-los-pdf-huerfanos-del-acta-del-inventario-inicial.md) para bienes); se crea cuando esta se integre.
