---
id: T1-35
titulo: Sucesos: indicadores, recurrencia por km y paso a nivel, y exposición de referencia
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-10, T1-34]
requisitos: [REQ-SUC-035, REQ-SUC-036]
requiere_humano: false
---

## Objetivo

Indicadores del módulo y marca de recurrencia, usando los PaN cercanos del puerto `ConsultasDeRed` (método agregado en T1-10), y la exposición de referencia de los relojes vencidos en el tablero.

## Criterio de aceptación

- Los indicadores cuentan sucesos por tipo, gravedad, línea, ramal y período.
- Un suceso en un km o paso a nivel con sucesos en los 12 meses anteriores queda marcado recurrente con sus antecedentes (test con la implementación en memoria del puerto).
- Cada reloj vencido muestra la multa de referencia en UP y en US$ con el escenario de peaje elegido; cambiar el escenario recalcula los US$ y no las UP.
- Los indicadores y la recurrencia cuentan solo los sucesos dentro del alcance de quien consulta (`filtroDeAlcance` en SQL), con un test donde un usuario de otro ramal no ve los conteos ni los antecedentes ajenos.
- Pasa REQ-SUC-035 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-036 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/penalidades.ts
- SO-PE-001 V.1.12, V.2.1, V.2.6 y V.3.3.7; anexo IV 3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
