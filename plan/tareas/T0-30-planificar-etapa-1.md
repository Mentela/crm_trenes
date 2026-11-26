---
id: T0-30
titulo: Planificar las tareas de la etapa 1
etapa: 0
modulo: plan/tareas
estado: lista
depende: [T0-20, T0-21, T0-22, T0-23]
requisitos: []
requiere_humano: false
---

## Objetivo

Con los requisitos de SUC, RED, BIE y AMB, escribir las tareas `T1-NN-*.md` de la etapa 1: cada una de menos de un día de agente, un solo módulo, con dependencias, requisitos que cubre y criterio de aceptación. La migración de sucesos parte del código de la demo, dividida por capa (dominio, base, casos de uso, rutas, pantallas, expediente).

## Criterio de aceptación

- Todo requisito de etapa 1 queda cubierto por al menos una tarea
- Ninguna tarea toca dos módulos
- Las dependencias forman un grafo sin ciclos
- La primera tarea de cada módulo crea su `SPEC.md` y su esqueleto de carpetas

## Fuentes

- plan/PLAN.md
- plan/requisitos/
- C:/Users/loren/Proyectos/demo_trenes/ (código a migrar)

## Notas

- (sin notas)
