---
id: T1-52
titulo: Ambiente: incidentes ambientales a partir de los eventos de sucesos
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-22, T1-46]
requisitos: [REQ-AMB-010]
requiere_humano: false
---

## Objetivo

Abrir un incidente ambiental cuando sucesos registra un incendio, un derrame o un daño ambiental, suscribiéndose a sus eventos por nombre con un esquema propio (sin importar `@crm/sucesos`).

## Criterio de aceptación

- Un `sucesos.suceso_registrado` o `sucesos.suceso_actualizado` de tipo incendio o derrame, o con daño ambiental, abre un incidente vinculado (idempotente).
- El incidente tiene evaluación del impacto, medidas de contención y cierre con evidencia o fundamento; un derrame deja el aviso a Seguridad del Trabajo con hora y constancia.
- El suscriptor se suma a `suscriptores` de `src/worker.ts`.
- El incidente toma empresa, línea y ramal del evento del suceso (T1-22 los publica); sus rutas siguen el criterio de alcance de T1-46 (`filtroDeAlcance` en los listados, `exigir()` por id), con un test donde un usuario de otra empresa no ve el incidente.
- Pasa REQ-AMB-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md)
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §3
- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- `modulos/sucesos/SPEC.md`
- Técnico 2.1.1.1; SO-001 III.1.3; contrato 8.9.3 inc. 7

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-52, modo autónomo): (1) reglas puras en `modulos/ambiente/src/dominio/incidentes.ts` (qué suceso abre, lector tolerante del evento, faltas de evaluación, medida, aviso y cierre); (2) migración `0008-incidentes-ambientales.sql` con el cierre respaldado por la base; (3) caso de uso `aplicacion/incidentes.ts` (suscriptor idempotente + evaluación, medidas, aviso, cierre, lectura y listado con alcance); (4) rutas `http/incidentes.ts`; (5) suscriptor en `src/worker.ts`; (6) SPEC, contratos y `docs/arquitectura.md`. TDD: tests de dominio, de base y de integración primero.
- Hecho: el suscriptor `ambiente.incidentes-desde-sucesos` escucha `sucesos.suceso-registrado` y `sucesos.suceso-actualizado` (los nombres con guion de `modulos/sucesos/SPEC.md`, como anota T1-18), versión 1, por su nombre y sin importar `@crm/sucesos`. Abre un incidente por suceso (único en la base, `on conflict do nothing`) con empresa, línea, ramal y km del evento; un cambio del suceso suma orígenes y, si es más nuevo que el último aplicado, mueve el incidente abierto. Rutas `GET /ambiente/incidentes` (`filtroDeAlcance` en SQL), `GET /ambiente/incidentes/:id` y `POST …/evaluacion`, `…/medidas`, `…/aviso-a-seguridad` y `…/cierre` (`exigir()` por id, `version` con 409). Seis eventos nuevos documentados en `SPEC.md`. Tests: `src/dominio/incidentes.test.ts`, `src/db/incidentes.test.ts`, `src/http/incidentes.test.ts` (con un usuario de otra empresa y uno de otro ramal que no ven el incidente). `src/http/plugin.test.ts` suma las seis rutas nuevas a la lista exacta de rutas del módulo.
- Desvío del criterio «el suscriptor se suma a `suscriptores`»: el handler necesita el fin de la concesión para `conservar_hasta` (contrato 24.3.3), que es configuración de la app. Por eso sale de `crearSuscriptoresDeAmbiente({ concesion })`, igual que las tareas salen de `crearTareasDeAmbiente`; `suscriptores` (estática) sigue vacía y la fábrica la incluye. Hace falta que `apps/worker/src/registro.ts` monte `crearSuscriptoresDeAmbiente` con la configuración (hoy el worker no registra ningún módulo): queda para la tarea que arme la composición del worker (fuera del alcance: otro paquete).
- Interpretaciones («validar con el asesor»): el aviso del derrame lo registra una persona (hora, destinatario, medio, constancia y documento opcional); el sistema lo marca pendiente (`avisoPendiente`, filtro del listado) y publica `requiereAvisoASeguridad` en el evento de apertura para quien notifique. Solo la marca de derrame lo exige (el tipo `incendio_derrame` sin marca no dice cuál fue). La escala de magnitud (`baja`, `media`, `alta`) y los componentes afectados son propios. Un cambio del suceso que llega con el incidente ya cerrado no lo reabre.
- Revisión: no había herramienta de subagentes en esta sesión; la revisión de `delta4c-dev:revision` (roles de revisor de código y de seguridad) se hizo en la misma sesión, leyendo el diff completo. Sin hallazgos críticos ni altos.
