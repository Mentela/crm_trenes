---
id: T1-432
titulo: Bienes: prioridad alta: el inventario inicial no se congela con otra acta que la de la red
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-421, T1-453]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Cada línea tiene una sola Acta de Toma de Posesión, y con ella se congelan dos cosas: la red y el inventario inicial de bienes. [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) controla que el acta de la red coincida con la de bienes. El caso inverso no lo controla nadie: bienes se puede congelar después con otra fecha u otra referencia. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #449).

## Criterio de aceptación

- Si la red de esa línea ya tiene su acta confirmada, congelar el inventario inicial con otra fecha u otra referencia responde 409 y no congela nada. El mensaje dice cuál es la de la red.
- Si la red todavía no tiene acta, se congela como hoy.
- Se prueba en los dos órdenes, primero la red y primero bienes, y que el acta de otra línea no afecta.
- Dos confirmaciones a la vez, una en cada módulo, no dejan los dos congelados con datos distintos, con test.
- La lectura entre módulos va por el puerto de contratos (ADR 0009). Si hace falta otra cosa, ADR en `Propuesta` y tarea `bloqueada`.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** los dos congelados no tienen vuelta atrás.
- Pedida por la sesión de revisión en la PR #449, 2026-12-24.
- El acta confirmada de la red y su candado los exporta [T1-453](T1-453-red-ferroviaria-prioridad-alta-exportar-el-acta-confirmada-con-su-candado.md). La lectura inversa, la de bienes para la red, ya está en [T1-439](T1-439-bienes-prioridad-alta-exportar-el-acta-del-inventario-inicial-congelado.md).
- Las dos congelaciones toman los candados en el mismo orden. Con dos a la vez y actas distintas, solo una queda (sesión de revisión, PR #463).
