---
id: T1-207
titulo: Worker: registrar la conciliación de las fotos pendientes de bienes con el almacén de archivos
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-206]
requisitos: []
requiere_humano: true
---

## Objetivo

Montar en el worker la tarea programada `bienes.conciliar-fotos` que exporta `@crm/bienes/worker` (T1-206). El worker hoy no tiene almacén de archivos: `Puertos` de `apps/worker/src/registro.ts` solo lleva `concesion` y `consultasDeRed`, y `apps/worker/package.json` no depende de `@crm/archivos`.

## Criterio de aceptación

- `apps/worker/package.json` suma `@crm/archivos`. `composicion.ts` arma un único almacén con `crearAlmacen(configuracionDesdeEntorno(entorno))` (como `apps/api/src/composicion.ts`) y `Puertos` suma `almacen: Almacen`, con un comentario que diga para qué lo usa (solo consultar; el worker no sube).
- En `modulos` de `src/registro.ts`, la entrada de bienes pasa a `tareas: ({ almacen }) => [...tareasDeBienes, crearTareaDeConciliarFotos({ almacen })]` (el nombre que defina T1-206).
- Las variables `ARCHIVOS_*` que exige `configuracionDesdeEntorno` (`plataforma/archivos/src/configuracion.ts`) son obligatorias para el worker como para la API; crearlas en `infra/`, `docker-compose.yml` y CI es de una persona (archivos de control).
- Tests en `apps/worker` (junto a los de composición o registro): la tarea `bienes.conciliar-fotos` queda registrada y recibe el almacén del punto de composición (un almacén de prueba, sin MinIO); sin la configuración de archivos el worker no arranca, con un mensaje que nombra la variable que falta.
- Al registrar `bienes.conciliar-fotos`, el `retryLimit` del trabajo queda fijado (por ejemplo, 0: la corrida siguiente, una hora después, es el reintento) y un test cubre el job que termina `failed`: desde la #402 (T1-300) la corrida lanza `ConciliacionConErrores` al final si alguna foto tuvo un error no transitorio, así que pg-boss lo marca fallido; el test comprueba que eso no frena las corridas siguientes ni reintenta en el acto.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #213 (T1-135), sesión del 2026-12-02.
- ADR 0009 §2 (puertos inyectados desde el punto de composición); ADR 0002.
- Revisión de la PR #402 (T1-300), sesión de revisión del 2026-12-21: criterio del `retryLimit` y del job `failed`.
- Verificado contra `origin/desarrollo` (`231e04c`): `apps/worker/src/registro.ts` (`Puertos`, entrada de bienes con `tareasDeBienes`), `apps/worker/src/composicion.ts` y `package.json`; `apps/api/src/composicion.ts` (`crearAlmacen(configuracion.archivos)`); `plataforma/archivos/src/configuracion.ts`.

## Notas

- Creada por T1-203 (2026-12-02). Humana porque depende de T1-206, que es humana (T0-30 inst. 9 y ADR 0012), y porque suma el almacén COMPLIANCE a un proceso más.
- Visto al verificar: la entrada de bienes de `registro.ts` usa solo `tareas` de `@crm/bienes/worker` (vacía) y no monta `crearTareasDeBienes` (el reloj del informe conjunto, REQ-BIE-003), que pide la fecha de firma del contrato y el worker no la tiene en su configuración (pendiente desde T1-44). No es de esta tarea: lo monta T1-208 (prioridad alta, primera de la próxima tanda humana; revisión de la PR #220). La que se integre segunda junta las dos listas en la entrada de bienes (`[...crearTareasDeBienes(...), crearTareaDeConciliarFotos({ almacen })]`).
- Ajustada por [T1-367](T1-367-plan-seguimientos-de-la-402.md) (2026-12-21): criterio del `retryLimit` y del job `failed`, pedido por la revisión de la #402.
