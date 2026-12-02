---
id: T1-206
titulo: Bienes: caso de uso y tarea programada que concilian las fotos pendientes de las observaciones con el almacén
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-204, T1-205]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Una foto de observación queda `pendiente` si la subida se cortó entre el paso 1 (intención) y el 3 (versión) de la carga de T1-135. Nadie la cierra: no sale en la observación pero ocupa su huella y su lugar en el tope. La migración `0008-archivo-de-las-fotos.sql` ya trae el estado `fallida` (transición `pendiente` → `fallida` sin versión) y el índice parcial `fotos_de_observacion_pendientes` (`empresa_id, registrada_en`) para esto. Esta tarea agrega el caso de uso y lo exporta desde `@crm/bienes/worker` con la forma que ya tienen `modulos/acceso/src/worker.ts` y `modulos/exportacion/src/worker.ts` (`TareaDe<Módulo>` compatible con `TareaProgramada` de `apps/worker`; hoy las dos exportan `tareas` vacías: el registro de tareas de un módulo en `apps/worker` está planeado en T1-126 y T1-149, ambas `lista`, no implementado); el registro va en T1-207.

## Criterio de aceptación

- Caso de uso `conciliarFotosPendientes(deps)` en `src/aplicacion/` (con `db`, `almacen` y `reloj`), que toma las fotos `pendiente` con `registrada_en` anterior a una antigüedad mínima (constante con su motivo: más que lo que puede durar una carga con el `bodyLimit` de T1-135; por ejemplo 1 h), en lotes, con `for update skip locked` (así no pisa un reintento en curso de T1-204 ni otra corrida), y por cada una consulta su clave con `almacen.consultar` (T1-205):
  - el archivo está y su huella es la de la intención, y el informe inicial de la línea sigue abierto: pasa a `guardada` con la versión, se audita y se publica `observacion-ampliada` con la foto, en una transacción (outbox), como el paso 3 de `completarCarga` (`src/aplicacion/observaciones.ts`);
  - el archivo está pero el informe ya se cerró: pasa a `fallida` y la auditoría guarda la versión encontrada (contrato 6.3.5: cerrado el informe no se asienta nada nuevo; el informe cerrado lleva solo las guardadas, test de T1-204). El archivo queda en el almacén por la retención COMPLIANCE (ADR 0002);
  - el archivo está con otra huella: pasa a `fallida` y la auditoría lo registra con las dos huellas;
  - el archivo no está (`null`): pasa a `fallida` (la huella queda libre y la misma foto se puede volver a cargar, como ya prueba `http/observaciones.test.ts`);
  - un error del almacén deja la foto `pendiente` para la próxima corrida y sigue con las demás (se registra en el log, sin el contenido).
- Actor de la auditoría propio del sistema, como `ACTOR_DEL_INFORME_CONJUNTO` (`src/aplicacion/informeConjunto.ts`): por ejemplo `sistema:bienes.conciliar-fotos`.
- `src/worker.ts` exporta una fábrica (por ejemplo `crearTareaDeConciliarFotos({ almacen, reloj? })`) que devuelve una `TareaDeBienes` `bienes.conciliar-fotos` con su cron (fuera de la hora en punto, como el reloj del informe conjunto, minuto 23) y zona `America/Argentina/Buenos_Aires`. El tipo del almacén es el `Almacen` de `@crm/archivos`, que el módulo ya importa.
- Tests contra PostgreSQL y MinIO reales, con `REQ-BIE-005` en el título: las cuatro salidas de arriba; una pendiente más nueva que la antigüedad mínima no se toca; un error del almacén deja la pendiente; dos corridas en paralelo no concilian dos veces la misma foto; la tarea exportada llama al caso de uso con el almacén que recibe.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #213 (T1-135), sesión del 2026-12-02; Notas de T1-135 («Seguimiento: conciliar las fotos `pendiente`»).
- REQ-BIE-005; contrato 6.1.5 y 6.3.5; ADR 0002; ADR 0003 (outbox).
- Verificado contra `origin/desarrollo` (`231e04c`): `modulos/bienes/db/migraciones/0008-archivo-de-las-fotos.sql` (índice `fotos_de_observacion_pendientes`, estado `fallida`), `src/aplicacion/observaciones.ts` (`completarCarga`, `huellasDeLaObservacion`), `src/aplicacion/informeConjunto.ts` (`ACTOR_DEL_INFORME_CONJUNTO`) y `src/worker.ts` (`TareaDeBienes`, `crearTareasDeBienes`).

## Notas

- Creada por T1-203 (2026-12-02). Humana porque depende de T1-205 (`plataforma/archivos`, humana; ninguna automática depende de una humana, T0-30 inst. 9 y ADR 0012) y porque marca como fallida o asienta evidencia de las observaciones que caducan con el informe (contrato 6.1.5 y 6.3.5).
- Depende de T1-205 por `Almacen.consultar`, que es miembro obligatorio del puerto: el doble de `src/http/observaciones.test.ts` ya lo trae delegado al real (lo agrega T1-205) y los dobles de T1-204 se arman esparciendo el real. Los dobles nuevos de esta tarea siguen la misma forma (`{ ...real.almacen, consultar }`).
- Depende de T1-204 porque las dos tocan las pendientes: el reintento reusa la intención y la conciliación la cierra; con el `skip locked` y el `where estado = 'pendiente'` del paso 3 no se pisan.
