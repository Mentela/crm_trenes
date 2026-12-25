---
id: T1-440
titulo: API: prioridad alta: conectar el Acta de Toma de Posesión de la red
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-421, T1-439]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

[T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) registra y confirma el Acta de TdP, pero en la aplicación real la confirmación responde 503 hasta que la API le pase la lectura del acta de bienes. Además, el PDF del acta no puede pasar de unos 750 KB. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `apps/api` le pasa al plugin de la red la lectura `leerActaDelInventarioInicial` de `@crm/bienes/consultas` y el tamaño máximo de archivo.
- `POST /red/actas-de-tdp` entra en la lista de cuerpos grandes de `topeDeCuerposGrandes.test.ts`, con el mismo tope que los demás PDF.
- De punta a punta con la aplicación armada: con la misma acta en bienes, la confirmación congela la red; con otra fecha u otra referencia responde 409 y no congela nada.
- Sin el almacén de archivos la API falla como con las demás rutas que suben archivos. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.2 y 9.6.7; REQ-RED-022.

## Notas

- `apps/api/src/composicion.test.ts` exige la lista exacta de lo que importa `composicion.ts`. Se le suma `@crm/bienes/consultas` y sigue siendo exacta: la PR lo justifica (sesión de revisión, PR #463).
- **Sensible, prioridad alta:** deja en uso el congelamiento de la red.
- Propuesta en [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) (PR #456), 2026-12-24.
