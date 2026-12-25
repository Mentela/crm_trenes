---
id: T1-466
titulo: API: límite de frecuencia para los PDF de las actas de toma de posesión
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-310, T1-440]
requisitos: [REQ-PLA-010]
requiere_humano: true
---

## Objetivo

Cada PDF del Acta de Toma de Posesión queda en el almacén y no se puede borrar. Registrar y descartar un acta en bucle deja hasta 50 MB por vuelta; antes de [T1-440](T1-440-api-prioridad-alta-conectar-el-acta-de-toma-de-posesion-de-la-red.md) no pasaba de unos 750 KB. [T1-310](T1-310-api-limite-de-frecuencia-por-usuario-de-las-rutas-que-suben-el-pdf-de-la-constatacion.md) ya limita por usuario las rutas parecidas de bienes.

## Criterio de aceptación

- `POST /red/actas-de-tdp` y la ruta de bienes que sube el PDF de su acta entran en la ventana por usuario de T1-310, con 429 y `retry-after`.
- El límite deja cargar las tres líneas y corregir un error de carga sin esperar. El valor queda justificado en Notas.
- Con test por cada ruta y con la aplicación armada. Las demás rutas de la ventana no cambian. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; ADR 0015 y 0017; técnico 9.2.2 y 9.2.3; REQ-PLA-010.

## Notas

- **Sensible:** límites de uso. Prioridad baja.
- Pedida por la sesión de revisión en la PR #471, 2026-12-25.
