---
id: T1-208
titulo: Worker, prioridad alta y primera de la próxima tanda humana: montar el reloj del informe conjunto de bienes
etapa: 1
modulo: apps/worker
estado: hecha
depende: []
requisitos: [REQ-BIE-003]
requiere_humano: true
---

## Objetivo

**Prioridad alta: va primera en la próxima tanda humana.** Hallazgo alto de la revisión de la PR #220 (T1-203), sesión de revisión del 2026-12-02, aplicado por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Reloj del informe conjunto sin montar en el worker»).

El reloj del informe conjunto de la transición (REQ-BIE-003; contrato 5.2.1 inc. 1 y PBCG 3.2.2.2: el informe vence a los 120 días de la firma del contrato y avisa 30 días antes) no corre: `modulos/bienes/src/worker.ts` lo arma en `crearTareasDeBienes({ firmaDelContrato, reloj? })` (tarea `bienes.reloj-del-informe-conjunto`, cron `23 * * * *`), pero la entrada de bienes de `apps/worker/src/registro.ts` solo registra `tareas` de `@crm/bienes/worker`, que está vacía. El worker tampoco tiene la fecha de firma del contrato en su configuración (`apps/worker/src/configuracionDeLosModulos.ts`, `ConcesionDelWorker`: empresa, toma de posesión, fin y líneas). REQ-BIE-003 vuelve a `Estado: en-curso` hasta que se cierre esta tarea.

## Criterio de aceptación

- `ConcesionDelWorker` (`src/configuracionDeLosModulos.ts`) suma la fecha de firma del contrato (`AAAA-MM-DD`; por ejemplo `firmaDelContrato`, de la variable `CONCESION_FIRMA_DEL_CONTRATO`), validada como fecha civil y anterior o igual a la toma de posesión (contrato 5.2.1: la transición corre desde la firma hasta la TdP). Es obligatoria en producción como `CONCESION_TOMA_DE_POSESION` (una fecha de ejemplo correría el reloj desde un día falso) y tiene un valor de desarrollo coherente con la TdP de desarrollo. El problema se nombra con la variable, como los demás.
- En `modulos` de `src/registro.ts`, la entrada de bienes pasa a `tareas: ({ concesion }) => crearTareasDeBienes({ firmaDelContrato: concesion.firmaDelContrato })` (`crearTareasDeBienes` ya incluye `tareas`), con un comentario que cite REQ-BIE-003 y el contrato 5.2.1 inc. 1, como las entradas de sucesos y ambiente.
- Tests en `apps/worker`, con `REQ-BIE-003` en el título: la tarea `bienes.reloj-del-informe-conjunto` queda registrada al componer los módulos (`componerModulos`) con la firma de la configuración; sin la variable en producción el worker no arranca y el mensaje la nombra; una fecha inválida o posterior a la TdP se rechaza.
- **Se autoriza** agregar `"bienes.reloj-del-informe-conjunto"` a la lista `TAREAS_DE_LA_ETAPA_1` de `src/composicion.test.ts` (líneas 22 a 33 en `f252719`), en el lugar que le toque por el orden de registro: la lista enumera lo que hoy se registra y la tarea nueva se registra; no se cambia ningún otro `it`, assert ni dato.
- Crear la variable en `infra/`, `docker-compose.yml` y CI es de una persona (archivos de control); la tarea lo deja dicho en la PR.
- Al integrarse, REQ-BIE-003 vuelve a `Estado: hecho` en `plan/requisitos/BIE.md`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #220 (T1-203), sesión del 2026-12-02: hallazgo alto.
- REQ-BIE-003; contrato 5.2.1 inc. 1 y PBCG 3.2.2.2; ADR 0008 (configuración del entorno) y ADR 0009 §2 (puertos desde el punto de composición).
- Verificado en `f252719`: `apps/worker/src/registro.ts` (entrada de bienes con `tareas: () => tareasDeBienes`), `apps/worker/src/configuracionDeLosModulos.ts` (`ConcesionDelWorker`, sin firma del contrato), `apps/worker/src/composicion.test.ts` (`TAREAS_DE_LA_ETAPA_1`, sin tareas de bienes) y `modulos/bienes/src/worker.ts` (`crearTareasDeBienes`, `RELOJ_DEL_INFORME_CONJUNTO`).

## Notas

- Creada en la rama de T1-203 (2026-12-02) por la revisión de la PR #220. Humana porque cambia un test existente (`composicion.test.ts`, autorizado arriba) y suma una variable de configuración obligatoria en producción del worker, y porque la pidió así la sesión de revisión.
- La vio T1-207 al verificar (Notas de T1-207). Independiente de T1-207: las dos tocan la entrada de bienes de `registro.ts`; la que se integre segunda junta las dos listas (`[...crearTareasDeBienes(...), crearTareaDeConciliarFotos({ almacen })]`).
- La fecha de firma del contrato está pendiente desde T1-44 (`crearTareasDeBienes({ firmaDelContrato })` sin quien la llame en el worker).
- Hecha (2026-12-03, agente autónomo). Plan seguido: tests rojos primero (configuración, composición y proceso), después `configuracionDeLosModulos.ts` y `registro.ts`.
  - `ConcesionDelWorker.firmaDelContrato` sale de `CONCESION_FIRMA_DEL_CONTRATO`: fecha civil `AAAA-MM-DD`, no posterior al día de la TdP (en la zona con que se escribe la TdP, como `CONCESION_FIN`), obligatoria en producción. Fuera de producción, sin la variable, vale 120 días antes del día de la TdP (2026-11-01 con la TdP de desarrollo): así sigue siendo coherente si un test o un entorno de desarrollo cambia solo la TdP (`redFerroviaria.test.ts` usa una TdP de 2024 y no se tocó).
  - La entrada de bienes de `registro.ts` llama a `crearTareasDeBienes({ firmaDelContrato: concesion.firmaDelContrato })`, con el comentario de REQ-BIE-003 y el contrato 5.2.1 inc. 1.
  - Tests con `REQ-BIE-003`: `configuracionDeLosModulos.test.ts` (obligatoria en producción, fecha inválida, posterior a la TdP, valor de desarrollo), `composicion.test.ts` (la tarea queda registrada con cron y zona, y la firma de la configuración llega a la fábrica) y `principal.test.ts` (sin la variable en producción el proceso sale con 1 y la nombra). `TAREAS_DE_LA_ETAPA_1` suma `bienes.reloj-del-informe-conjunto` después de las de sucesos (autorizado arriba).
  - Para revisar (persona): al volverse obligatoria en producción, los fixtures de producción de tests existentes tuvieron que sumarla: `PRODUCCION` de `configuracionDeLosModulos.test.ts` y `CONCESION_DE_PRODUCCION` de `principal.test.ts` suman la variable; los `toEqual` de la concesión suman `firmaDelContrato` y la lista de obligatorias en producción suma su problema al final. Ningún assert se sacó ni se debilitó; sin esos cambios los casos de producción existentes fallaban por la variable nueva, no por su comportamiento.
  - Queda para una persona (archivos de control): crear `CONCESION_FIRMA_DEL_CONTRATO` en `infra/`, `docker-compose.yml`, `.env.example` y CI. La API (`apps/api/src/configuracionDeLosModulos.ts`) tampoco tiene la firma; si algún módulo la pide ahí, es otra tarea.
- **Al día con `desarrollo` el 2026-12-22.** El test de la exportación de punta a punta (`apps/api/src/exportacionDePuntaAPunta.test.ts`, T1-261, integrado después de esta rama) arranca el worker en modo producción: sin la variable nueva no arrancaba. Suma `CONCESION_FIRMA_DEL_CONTRATO` a su entorno; ningún título ni assert cambia. Es un archivo de `apps/api`, fuera del módulo, pero sin ese cambio `desarrollo` quedaría en rojo.

## Para la revisión final

- **Tema:** plazos con multa y configuración de producción
- **Prioridad:** alta
- **Qué cambió:** el worker corre el reloj del informe conjunto de la transición, contado desde la firma del contrato.
- **Por qué es sensible:** el informe vence a los 120 días de la firma (contrato 5.2.1 inc. 1; PBCG 3.2.2.2), y la fecha la carga una persona.
- **Qué mirar:** que `CONCESION_FIRMA_DEL_CONTRATO` en producción sea la fecha real de la firma. Sin ella el worker no arranca.
- **Si está mal:** se corrige la variable y se reinicia el worker; los avisos ya enviados con la fecha equivocada hay que aclararlos.
