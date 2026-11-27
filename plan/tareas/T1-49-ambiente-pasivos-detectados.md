---
id: T1-49
titulo: Ambiente: pasivos detectados clasificados contra la línea de base aprobada y reloj de 20 días hábiles
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-47]
requisitos: [REQ-AMB-006, REQ-AMB-007]
requiere_humano: false
---

## Objetivo

Registrar los pasivos detectados después de la TdP y clasificarlos contra la línea de base aprobada, con el reloj del pasivo preexistente no conocido. La comunicación a la AC con constancia es T1-79.

## Criterio de aceptación

- Al registrar un pasivo se muestran los de la línea de base aprobada del mismo ramal dentro de la tolerancia.
- La clasificación es una de tres, exige fundamento y queda en la auditoría; sin línea de base aprobada nada se clasifica como «incluido en la línea de base».
- «Preexistente no conocido» abre un reloj que vence al final del vigésimo día hábil desde la detección, sin feriados nacionales.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el pasivo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el pasivo.
- Pasa REQ-AMB-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-AMB-007 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-79.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.5.1 a 19.5.3, 23.7 y 30.2.1

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Hecha por T1-49 (agente autónomo). Plan seguido: dominio puro con tests → migración `0005-pasivos-detectados.sql` con sus restricciones → casos de uso con auditoría y outbox → rutas con esquemas → tests de integración contra PostgreSQL + PostGIS y S3 reales.
  - Dominio (`modulos/ambiente/src/dominio/pasivosDetectados.ts`): datos del pasivo detectado (en la TdP o después, no futuro), tres clasificaciones con fundamento, coincidencias con la línea de base aprobada del mismo ramal dentro de la tolerancia (distancia entre tramos, 0 si se superponen) y reloj de 20 días hábiles con `@crm/plazos` (calendario administrativo sin asuetos cargados: solo fines de semana y feriados nacionales).
  - Rutas `GET`/`POST /ambiente/pasivos-detectados`, `GET`/`PATCH /ambiente/pasivos-detectados/:id` y `POST …/:id/clasificacion`, con permiso `ambiente.pasivo-detectado`. El alta y la lectura devuelven `lineaDeBaseAprobada` (la última versión con acto «aprobada» de la empresa en la línea) y `coincidencias` de su contenido congelado. Eventos `ambiente.pasivo-detectado-registrado`, `-actualizado` y `-clasificado` (SPEC.md).
  - Decisiones: el pasivo entra sin clasificar y la clasificación es una acción aparte que confirma una persona (se puede reclasificar con `version`; cada una queda auditada como `clasificar`). Un «incluido» vincula un pasivo de la versión aprobada del mismo ramal (no se exige que esté dentro de la tolerancia: la tolerancia solo propone) y no cambia de línea ni de ramal sin reclasificarlo. La descripción del pasivo detectado es obligatoria. Sin fotos: la comunicación con fotos y constancia es T1-79.
  - Tolerancia por omisión 0,1 km (`toleranciaDeCoincidenciaKm` en las dependencias del plugin, entre 0 y 10; «Interpretación: validar con el asesor»). Pendiente fuera del módulo: que `apps/api` la lea de su configuración (otra tarea; hoy usa la de omisión).
  - REQ-AMB-006 pasa a `hecho`; REQ-AMB-007 queda `en-curso` con sus tests (el reloj): lo cierra T1-79 con el aviso a la AC, el «cumplido tarde» y la «eximición en riesgo».
  - `modulos/ambiente/src/http/plugin.test.ts` suma las cinco rutas nuevas a la lista exhaustiva de rutas y permisos (no se aflojó nada). `@crm/plazos` entra como dependencia del módulo (solo cambia su importer en `pnpm-lock.yaml`).
  - Revisión: la sesión no tenía herramienta para lanzar subagentes, así que la revisión de código y seguridad de `delta4c-dev:revision` la hizo el mismo agente con los roles de `agents/revisor-codigo.md` y `agents/revisor-seguridad.md`; corrigió que una tolerancia mal configurada fallara recién en la primera lectura (ahora falla al montar el plugin).
  - Verificación: `pnpm verificar` en verde con `DATABASE_URL=…/crm_t1_49`. Sin pantallas: no aplica e2e.
