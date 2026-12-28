---
id: T1-511
titulo: Sucesos: quitar el respaldo de la emisión con registro
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-338, T1-350]
requisitos: [REQ-SUC-034]
requiere_humano: true
---

## Objetivo

`emitirConRegistro` guarda un camino de respaldo para un `@crm/informes` que no registre la auditoría en la misma transacción. [T1-338](T1-338-sucesos-el-contrato-de-la-emision-se-prueba-con-el-informes-real.md) probó que el paquete real ya cumple, así que el respaldo sobra. Algunos textos todavía dicen que «hoy» no cumple.

## Criterio de aceptación

- `emitirConRegistro` usa solo el contrato transaccional. Con un `Informes` que no lo cumple falla con un error claro, y no emite sin auditar.
- Se corrigen los textos viejos: `src/aplicacion/informes.ts`, `SPEC.md` y el título del `describe`.
- Los tests del respaldo se quitan solo si prueban un camino que ya no existe, y la nota dice cuáles y por qué. Los demás asserts no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3; REQ-SUC-034.

## Notas

- **Sensible, prioridad media:** lo usan los documentos que van a la CNRT.
- Orden: prioridad baja. Va después de [T1-350](T1-350-sucesos-el-respaldo-de-la-emision-corre-tambien-en-la-reemision.md), que resuelve qué pasa con un informe que ya se emitió sin auditoría.
- Decidida al revisar la PR #524, 2026-12-25.
