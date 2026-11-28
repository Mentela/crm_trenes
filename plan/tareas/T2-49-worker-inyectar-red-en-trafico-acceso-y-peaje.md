---
id: T2-49
titulo: Worker: inyectar ConsultasDeRed en los suscriptores y tareas de tráfico, acceso y peaje
etapa: 2
modulo: apps/worker
estado: lista
depende: [T2-10, T2-36, T2-48]
requisitos: []
requiere_humano: false
---

## Objetivo

Inyectar desde `apps/worker/src/composicion.ts` el puerto `ConsultasDeRed` en las fábricas de `src/worker.ts` de tráfico, acceso y peaje que lo piden (recálculo de capacidad en T2-10, base del peaje en T2-36).

## Criterio de aceptación

- La composición del worker pasa la implementación del puerto a las fábricas; los suscriptores y tareas nuevos de la etapa 2 de los tres módulos quedan registrados.
- Test de integración con pg-boss real: un evento de cambio de secciones recalcula la capacidad del tramo, y un plan de carga aprobado genera la base de peaje con la distancia de la red.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `apps/worker/src/composicion.ts`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
