# Requisitos

Un archivo por módulo (`SUC.md`, `PEA.md`, …, códigos en [PLAN.md](../PLAN.md)). Cada obligación de la matriz por artículo ([docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt)) y de los hallazgos ([docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/)) se vuelve un requisito.

## Formato

```markdown
### REQ-REG-012 · Informar hechos relevantes en 24 h

- Fuente: Contrato 24.3.1
- Obligación: Informar hechos relevantes al Concedente y a la CNRT
- Plazo y multa: 24 h desde el conocimiento; 100 UP por día
- Criterio de aceptación: El reloj corre desde la hora de conocimiento y avisa a las 18 h; el envío queda con constancia
- Etapa: 3
- Estado: pendiente
```

Estados: `pendiente`, `en-curso`, `hecho`, `bloqueado`.

## Trazabilidad

Cada test que cubre un requisito lo nombra en su título: `it("REQ-REG-012: avisa a las 18 h del conocimiento", …)`. `pnpm trazabilidad` falla si un requisito está en `hecho` y ningún test lo nombra, o si un test nombra un requisito que no existe.
