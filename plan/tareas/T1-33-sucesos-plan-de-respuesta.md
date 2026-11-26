---
id: T1-33
titulo: Sucesos: plan de respuesta vigente, revisión anual, simulacros y capacitación
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-21]
requisitos: [REQ-SUC-019, REQ-SUC-020, REQ-SUC-021, REQ-SUC-022]
requiere_humano: false
---

## Objetivo

Registrar qué versión del PRE rige, sus revisiones, los simulacros y las capacitaciones anuales, con sus alertas, migrando la gestión de la demo.

## Criterio de aceptación

- Se sabe qué versión del PRE rige y desde cuándo, con las constancias de comunicación a la CNRT y de coordinación con cada operador; sin versión propia comunicada, la vigente es la del anexo 1.
- Cada revisión es una versión con fecha, motivo y responsable; un reloj vence a los 12 meses de la última y avisa antes; un cambio significativo abre una revisión pendiente.
- Cada simulacro registra fecha, escenario, participantes, resultados y acciones con evidencia; 12 meses sin simulacro generan una alerta.
- Cada capacitación registra fecha, contenido, instructor, asistentes y constancia; al cierre del año sale la lista del personal sin ella y el registro de un año se exporta.
- Rutas con `config.permiso`; las alertas son tareas programadas en `src/worker.ts`.
- Pasa REQ-SUC-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-022 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/gestion.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/gestion.ts
- Contrato 7.6.2; técnico 8.1

## Notas

- Creada por T0-30 (planificación de la etapa 1).
