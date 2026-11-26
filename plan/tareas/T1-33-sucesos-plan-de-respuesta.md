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
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión del PRE, el simulacro o la capacitación y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión del PRE, el simulacro o la capacitación.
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
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
