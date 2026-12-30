---
id: T2-91
titulo: Worker: avisar si la fecha de la toma de posesión no coincide con la del acta
etapa: 2
modulo: apps/worker
estado: lista
depende: [T2-87]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

La fecha de la toma de posesión está en la configuración (`CONCESION_TOMA_DE_POSESION`), en la decisión de tráfico y en el acta confirmada de red. Nadie las compara, y de la configuración salen plazos de sucesos, acceso y ambiente. **Va antes de la primera toma de posesión.**

## Criterio de aceptación

- Un control del worker compara, por línea con acta confirmada, la fecha del acta con la de la configuración y con la de la decisión de tráfico. Lee cada dato por los contratos de su módulo. Si difieren, deja un aviso con la línea y las fechas. No bloquea ni cambia ningún dato.
- Sin acta confirmada no avisa. El mismo desajuste no repite el aviso en cada vuelta (tests).
- Si para leer un dato hace falta algo que el contrato de otro módulo no da, se frena y se propone la tarea de ese módulo.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.5.2 y 7.1.1; [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md)

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md).
