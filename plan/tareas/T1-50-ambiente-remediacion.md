---
id: T1-50
titulo: Ambiente: remediación de los pasivos a cargo del concesionario
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-49]
requisitos: [REQ-AMB-008]
requiere_humano: false
---

## Objetivo

Seguir la remediación de cada pasivo a cargo del concesionario hasta su cierre con evidencia.

## Criterio de aceptación

- Un pasivo a cargo del concesionario tiene responsable, plan con fecha comprometida y estado; no pasa a «remediado» sin evidencia de cierre (fotos con huella y, si corresponde, informe o análisis).
- Una fecha comprometida vencida sin remediar genera una alerta (tarea programada).
- El listado de pasivos abiertos a cargo del concesionario se emite por línea con fecha de corte.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el pasivo o su plan de remediación y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el pasivo o su plan de remediación.
- Pasa REQ-AMB-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.5.2 a 19.5.4

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Plan (T1-50, agente autónomo), en `modulos/ambiente`:
  1. Dominio puro con tests (`src/dominio/remediacion.ts`): qué pasivo es a cargo del concesionario, reglas del plan (responsable, acciones, fecha comprometida entre la detección y el fin de la concesión), del cierre (fotos tomadas después de la detección, informe o análisis si el plan lo pide) y del vencimiento.
  2. Migración `0006-remediacion-de-pasivos.sql`: `remediaciones_pasivos`, `evidencias_remediacion` y `avisos_remediacion`, con `empresa_id`, `linea` y `ramal` indexados, conservación y lo remediado inalterable.
  3. Casos de uso (`src/aplicacion/remediaciones.ts`) con auditoría y outbox: abrir el plan, editarlo, cerrarlo con evidencia, listar, leer, listado de pasivos abiertos por línea con fecha de corte y la tarea de las remediaciones vencidas.
  4. Rutas `/ambiente/remediaciones…` con permiso `ambiente.remediacion` y tests de integración (PostgreSQL + MinIO reales), incluida otra empresa y el traslado fuera del alcance.
- Hecha por T1-50 (agente autónomo), según el plan de arriba.
  - Dominio (`modulos/ambiente/src/dominio/remediacion.ts`): a cargo del concesionario es el pasivo detectado clasificado `generado_por_obras_o_servicios` (contrato 19.5.2 y 19.5.3). El preexistente no conocido que pierde la eximición por no avisarse en 20 días hábiles (19.5.1; consulta 68) queda para T1-79, que registra esa comunicación: se suma en `CLASIFICACIONES_A_CARGO`. Plan con responsable, acciones, fecha comprometida (no anterior a la detección ni posterior al fin de la concesión, 19.5.4) y `requiereInforme`; cierre con `remediadoEl`, al menos una foto con captura posterior a la detección y, si el plan lo pide, informe o análisis; vencida desde el día siguiente a la fecha comprometida; CSV del listado de abiertos.
  - Migración `0006-remediacion-de-pasivos.sql`: `remediaciones_pasivos` (una por pasivo), `evidencias_remediacion` y `avisos_remediacion` (uno por plan y fecha comprometida). Lo remediado no cambia salvo seguir la línea y el ramal de su pasivo (`ambiente.remediacion_cerrada_inmutable()`). Sin clave foránea a `pasivos_detectados`: impediría que su `TRUNCATE` llegue al trigger que lo rechaza (lo prueba `db/pasivosDetectados.test.ts`); el caso de uso comprueba que el pasivo exista.
  - Rutas `GET`/`POST /ambiente/remediaciones`, `GET /ambiente/remediaciones/pasivos-abiertos` (por `linea` con `corte`, JSON o `formato=csv`), `GET`/`PATCH /ambiente/remediaciones/:id` y `POST …/:id/cierre`, con permiso `ambiente.remediacion`. Tarea `ambiente.remediacion-vencida` (cron `37 * * * *`, hora argentina) en `crearTareasDeAmbiente`. Eventos `ambiente.remediacion-de-pasivo-planificada`, `-actualizada`, `ambiente.pasivo-remediado` y `ambiente.remediacion-de-pasivo-vencida` (SPEC.md), sin el responsable.
  - Decisiones: el plan es de la empresa del usuario (un pasivo de otra empresa da 404 aunque lo vea). La línea y el ramal del plan son los del pasivo: si el pasivo se mueve (`PATCH` del pasivo detectado, con `exigir` sobre la ubicación nueva), el plan lo sigue en la misma transacción, también con `exigir`, auditado y publicado. Un pasivo con plan no se reclasifica fuera de «a cargo» (422). «Remediada» solo con el cierre, que es definitivo (409 después). El listado de abiertos usa la clasificación vigente (lo generado por las obras fue a cargo desde la detección aunque se clasificara después), la detección hasta el fin del día de corte y el cierre posterior al corte; muestra el plan si existía al corte, con su fecha comprometida actual.
  - Tests existentes ampliados sin aflojar nada: `http/plugin.test.ts` (seis rutas nuevas en la lista exhaustiva) y `http/documentos.test.ts` (la tarea nueva en la lista exhaustiva de tareas del worker).
  - Pendiente fuera del módulo (otra tarea): `apps/worker` todavía no registra lo que devuelve `crearTareasDeAmbiente` (tampoco las tareas de T1-47 y T1-48); al hacerlo, la alerta de remediación vencida queda andando sin más cambios. Sin pantallas: no aplica e2e.
  - Revisión: la sesión no tenía herramienta para lanzar subagentes, así que la revisión de `delta4c-dev:revision` la hizo el mismo agente con los roles de `agents/revisor-codigo.md` y `agents/revisor-seguridad.md`.
  - Verificación: `pnpm verificar` en verde con `DATABASE_URL=…/crm_t1_50` (166 archivos, 1634 tests; trazabilidad ok).
