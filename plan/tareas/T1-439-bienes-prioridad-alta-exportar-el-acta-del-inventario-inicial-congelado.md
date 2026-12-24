---
id: T1-439
titulo: Bienes: prioridad alta: exportar el acta del inventario inicial congelado
etapa: 1
modulo: modulos/bienes
estado: lista
depende: []
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

La red y bienes tienen que congelarse con la misma acta de toma de posesión. [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) ya compara la suya con la de bienes, pero bienes no exporta cómo leerla. Sin eso, la confirmación del acta en la red responde 503. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `@crm/bienes/contratos` exporta una lectura por empresa y línea del inventario inicial congelado: `{ fechaDelActa, referenciaDelActa }`, o `null` si todavía no hay.
- Recibe la conexión o la transacción de quien llama, para leer dentro de su transacción. No abre otra.
- No mezcla empresas ni líneas, con test.
- Tests contra la base con el rol `crm_app`. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.1, 5.4.2 y 9.6.7.

## Notas

- **Sensible, prioridad alta:** de esta lectura depende con qué acta se congela la red.
- Propuesta en [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) (PR #456), 2026-12-24.
- El candado compartido entre las dos congelaciones es de [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md).
