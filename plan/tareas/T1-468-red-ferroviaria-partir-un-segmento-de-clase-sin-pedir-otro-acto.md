---
id: T1-468
titulo: Red ferroviaria: partir un segmento de clase sin pedir otro acto
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-444]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

La Clase de Vía recibida se carga para el segmento de clase entero. Si el relevamiento da dos clases dentro de uno, hay que achicarlo y dar de alta el resto, y [T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md) pide un acto de la AC en los dos pasos aunque la exigida no cambie. Sin ese acto, se congela un solo valor para todo el segmento. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Un segmento de clase se parte en un km, en una sola operación. Las dos partes conservan la clase exigida, su vigencia y el acto que la respalda, sin pedir uno nuevo.
- Después, cada parte recibe su clase recibida con su fundamento.
- Partir no cambia la exigida en ningún km ni en ningún día, y queda auditado. No sirve para esquivar el acto de una suba: con test.
- Con el acta confirmada, lo congelado no cambia. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo III; REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** la clase recibida es la línea de base que se congela.
- Vista en la revisión de la PR #467, 2026-12-25.
