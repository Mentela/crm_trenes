---
id: T1-85
titulo: Worker: registrar las tareas y suscriptores de STC y tráfico
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-62, T1-84]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Registrar en el worker los relojes de STC (licencia a 90 y 30 días) y de tráfico (día 120 y TdP), que dependen de módulos que aprueba una persona.

## Criterio de aceptación

- Las tareas de los dos módulos quedan registradas con nombres únicos.
- Test de integración: una licencia a 30 días de vencer genera su aviso y una línea sin comunicación del sistema de tráfico avisa antes del día 120.
- Pasa REQ-STC-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-81, T1-93, T1-121, T1-84), con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-82), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- `apps/worker/src/composicion.ts` (T1-62)

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
