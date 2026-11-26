---
id: T1-52
titulo: Ambiente: incidentes ambientales a partir de los eventos de sucesos
etapa: 1
modulo: modulos/ambiente
estado: lista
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
