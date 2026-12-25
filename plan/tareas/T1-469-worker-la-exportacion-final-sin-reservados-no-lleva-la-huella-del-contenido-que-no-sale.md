---
id: T1-469
titulo: Worker: la exportación final sin reservados no lleva la huella del contenido que no sale
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-455]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La exportación completa del final de la concesión, pedida sin los datos reservados, deja afuera el contenido de los documentos de sucesos pero lleva la huella de cada versión y de sus firmas. Es el SHA-256 del contenido: un nombre o un legajo solo se recupera probando candidatos. [T1-455](T1-455-sucesos-prioridad-alta-reservar-el-contenido-de-los-documentos-en-las-exportaciones.md) ya la reserva en las exportaciones del módulo.

## Criterio de aceptación

- Sin los datos reservados, la huella de `sucesos.versiones_de_documento` y la de `sucesos.firmas_de_documento` no salen. Con ellos, salen completas.
- Lo mismo para cualquier otra huella que `HUELLAS_DE_TEXTOS_RESERVADOS` de sucesos nombra, si su texto no sale en esta exportación.
- El manifiesto dice qué columnas quedaron afuera y sigue verificando sobre lo que sale.
- Si hace falta leer esa lista desde sucesos y el módulo no la exporta en sus contratos, la tarea se bloquea y se abre otra en sucesos. Con test por cada columna. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible:** datos personales que salen de la empresa. Prioridad media.
- Vista en la PR #472, 2026-12-25.
