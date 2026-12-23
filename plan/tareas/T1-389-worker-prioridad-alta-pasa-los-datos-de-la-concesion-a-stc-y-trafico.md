---
id: T1-389
titulo: Worker: prioridad alta: pasa los datos de la concesión a los relojes de STC y tráfico
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-387, T1-388]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Los relojes de T1-387 y T1-388 necesitan la firma del contrato, la TdP y las líneas de la concesión. El worker ya las lee (`src/configuracionDeLosModulos.ts`), pero registra las tareas de los dos módulos sin pasárselas.

## Criterio de aceptación

- `src/registro.ts` arma las tareas de STC y de tráfico con los datos de la concesión.
- Test de integración con el worker real y como `crm_worker`: una licencia vencida, una línea con el simulador a 30 días de la TdP y una línea sin decisión de tráfico dejan cada una su aviso. Una segunda corrida el mismo día no suma ninguno.
- El día de la TdP se calcula en hora argentina a partir de `CONCESION_TOMA_DE_POSESION`. Test con un instante que cae en otro día en UTC.
- No cambian los nombres ni los horarios de las dos tareas. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; ADR 0009 §2.

## Notas

- **Sensible, prioridad alta:** pone en marcha los avisos de STC y tráfico.
