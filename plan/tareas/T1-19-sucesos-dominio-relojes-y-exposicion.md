---
id: T1-19
titulo: Sucesos: dominio de los relojes del suceso y exposición de referencia en UP
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-18]
requisitos: [REQ-SUC-004, REQ-SUC-005, REQ-SUC-006, REQ-SUC-007, REQ-SUC-008, REQ-SUC-029, REQ-SUC-030, REQ-SUC-031, REQ-SUC-036]
requiere_humano: false
---

## Objetivo

Migrar los relojes de la demo como dominio puro sobre `@crm/plazos` (feriados nacionales, días hábiles, reloj con aviso y estados), en lugar del reloj propio de la demo, y la exposición de referencia a multas del anexo IV.

## Criterio de aceptación

- Relojes con su base, vencimiento y aviso: restitución (24 h desde el conocimiento, aviso a las 18 h), restablecimiento («objetivo», separado), hecho relevante (24 h, solo con motivo), expediente (fin del 5.º día hábil), pedido de informe (48 h por agente), demandas (48 h corridas o 2 días hábiles según el convenio), aseguradora (24 h desde el primer parte que incluye el suceso) y fuerza mayor (10 DH y 10 DH desde la notificación).
- La hora de conocimiento nunca es anterior a la del suceso; un cumplimiento después del vencimiento queda «cumplido tarde».
- Cada reloj vencido da su multa de referencia en UP y su valor en US$ con el peaje máximo del escenario elegido (escenarios propios del módulo); cambiar el peaje recalcula los US$ y no las UP, y la UI lo rotula «exposición de referencia», nunca monto exigible.
- Cada regla cita su artículo en un comentario.
- Deja REQ-SUC-004 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-28.
- Deja REQ-SUC-005 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-28.
- Deja REQ-SUC-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Deja REQ-SUC-007 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-87.
- Deja REQ-SUC-008 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-24.
- Deja REQ-SUC-029 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-32.
- Deja REQ-SUC-030 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-74.
- Deja REQ-SUC-031 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-74.
- Deja REQ-SUC-036 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-35.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/plazos.ts
- C:/Users/loren/Proyectos/demo_trenes/domain/penalidades.ts
- C:/Users/loren/Proyectos/demo_trenes/domain/feriados.ts
- `plataforma/plazos`
- Anexo IV 3, 5.2 y 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): REQ-SUC-007 lo cierra T1-87.
