---
id: T1-34
titulo: Sucesos: tablero de seguimiento con relojes y estado de situación por línea
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-24, T1-27, T1-28]
requisitos: [REQ-SUC-034]
requiere_humano: false
---

## Objetivo

Consulta y rutas del tablero de sucesos abiertos con todos sus relojes, y el informe de estado de situación de una línea con fecha de corte sobre `@crm/informes`.

## Criterio de aceptación

- El tablero lista los sucesos abiertos con sus relojes en estado (en curso, por vencer, vencido, cumplido, cumplido tarde), ordenados por el vencimiento más próximo y filtrados por el alcance del usuario.
- El estado de situación de una línea se emite con fecha de corte y regenerarlo con el mismo corte da el mismo contenido.
- El filtro por alcance va en SQL con `filtroDeAlcance` (empresa, línea y ramal del suceso), con un test de integración donde un usuario de otra empresa no ve sus sucesos ni su estado de situación.
- Pasa REQ-SUC-034 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/reportes.ts
- `plataforma/informes`
- SO-PE-001 V.7; SO-001 IV.4.8

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
