---
id: T1-453
titulo: Red ferroviaria: prioridad alta: exportar el acta confirmada, con su candado
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-421]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

[T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md) pide que bienes no se congele con otra acta que la de la red, tampoco si las dos confirmaciones corren a la vez. Para eso bienes necesita leer el acta confirmada de la red y esperar a la confirmación en curso. La red todavía no exporta ninguna de las dos cosas. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `@crm/red-ferroviaria/contratos` declara la interfaz y `@crm/red-ferroviaria/consultas` exporta la función: por línea, `{ fechaDelActa, referenciaDelActa }` del acta confirmada, o `null` si no hay. Una pendiente o descartada no cuenta.
- Se llama dentro de la transacción de quien la usa y toma el mismo candado que la confirmación del acta: si hay una en curso en esa línea, espera a que termine y lee el resultado.
- No mezcla líneas. Otra línea no espera. Con test.
- Un test con dos transacciones comprueba la espera en los dos órdenes, sin que se traben entre sí.
- Tests contra la base con el rol `crm_app`. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.2; ADR 0009; REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** de esta lectura depende con qué acta se congela bienes.
- La sumó la sesión principal al ir a tomar T1-432, 2026-12-24: esa tarea es de `modulos/bienes` y esto es de la red.
