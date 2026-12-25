---
id: T1-469
titulo: Worker: prioridad alta: la exportación final sin reservados no lleva datos del personal
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-455, T1-471]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La exportación completa del final de la concesión, pedida sin los datos reservados, deja afuera el contenido de los documentos de sucesos, pero lleva la huella de cada versión y de sus firmas: es el SHA-256 del contenido, y un nombre o un legajo solo se recupera probando candidatos. Además lleva `auditoria/registro.csv` entero, donde hoy el contenido sale en claro ([T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md)). La nota de [T1-455](T1-455-sucesos-prioridad-alta-reservar-el-contenido-de-los-documentos-en-las-exportaciones.md) dice que quedan solo las huellas y los textos libres: falta la auditoría. **Tiene que estar antes de la primera exportación completa con datos reales.**

## Criterio de aceptación

- Sin los datos reservados, ningún nombre ni legajo de un formulario /02 o /05 aparece en ningún archivo del paquete, tampoco en `auditoria/registro.csv`. Con un test que los carga por la API y busca en todos los archivos.
- Sin los datos reservados, la huella de `sucesos.versiones_de_documento` y la de `sucesos.firmas_de_documento` no salen, ni cualquier otra que `HUELLAS_DE_TEXTOS_RESERVADOS` de sucesos nombra, si su texto no sale en esta exportación. Con ellos, salen completas.
- El manifiesto dice qué columnas quedaron afuera y sigue verificando sobre lo que sale. La cadena de auditoría se sigue pudiendo verificar.
- Si hace falta leer esa lista desde sucesos y el módulo no la exporta en sus contratos, la tarea se bloquea y se abre otra en sucesos. Con test por cada columna. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Vista en la PR #472; la auditoría la sumó la sesión de revisión, 2026-12-25.
