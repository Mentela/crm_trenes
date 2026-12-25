---
id: T1-528
titulo: Red: el nombre de una estación dada de baja se puede volver a usar
etapa: 1
modulo: plataforma/red
estado: lista
depende: [T1-514]
requisitos: [REQ-RED-012]
requiere_humano: true
---

## Objetivo

Una estación mal cargada se puede dar de baja antes del acta ([T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md)), pero su nombre queda ocupado: `red.estaciones` es única por ramal y nombre. Si se sacó por error, o estaba en otro km, no se puede volver a cargar con su nombre verdadero. **No es condición de la primera toma de posesión, salvo que se haya sacado una estación que sí existe:** en ese caso va antes de registrar el acta.

## Criterio de aceptación

- `plataforma/red` ofrece, para usar dentro de la transacción de quien da de baja, una forma de dejar libre el nombre. La estación sigue guardada con el nombre con que se cargó: no se borra ni se le cambia.
- Dos estaciones que valen no pueden tener el mismo nombre en un ramal, tampoco en carrera: lo sigue impidiendo la base.
- La migración es nueva, vale con datos ya cargados y no cambia ninguna fila. La nota lista quién lee `red.estaciones` por nombre y qué pasa con dos filas iguales.
- `crm_app` no gana más permisos que los necesarios. Los asserts existentes no se aflojan. `pnpm verificar` en verde.
- No cambia `modulos/red-ferroviaria`: lo usa [T1-530](T1-530-red-ferroviaria-cargar-la-estacion-bien-y-pedir-un-acto-que-no-este-en-blanco.md).

## Fuentes

- Contrato 5.4.2 y 9.6.7; [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1; REQ-RED-012.

## Notas

- Prioridad media. Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión en la PR #540, 2026-12-25.
