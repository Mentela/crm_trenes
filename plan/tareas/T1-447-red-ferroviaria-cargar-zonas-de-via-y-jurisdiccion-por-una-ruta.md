---
id: T1-447
titulo: Red ferroviaria: cargar zonas de vía y jurisdicción por una ruta
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-020, REQ-RED-021]
requiere_humano: true
---

## Objetivo

Las zonas de vía y la jurisdicción de cada tramo existen en la base, pero ninguna ruta las carga. En una base real quedan vacías.

## Criterio de aceptación

- El rol `concesionario` con alcance sobre el ramal carga y corrige cada una por segmento de km, con su fuente. Los demás roles solo leen (403).
- Una progresiva fuera del ramal, dos segmentos encimados de lo mismo o un valor que el catálogo no conoce responden 422 o 409, como en las demás cargas del módulo.
- Una corrección exige motivo, y nada se pisa ni se borra. La lectura a una fecha da lo que regía ese día, con test.
- No cambian el inventario congelado, con test.
- Desde que se pueden cargar, las zonas y las jurisdicciones entran en `huellaDelResto`: un cambio entre registrar y confirmar el acta da 409, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-020 y REQ-RED-021.

## Notas

- Los desvíos, el señalamiento y la autoridad vial también entran en `huellaDelResto` cuando tengan ruta. El señalamiento además se congela con el acta (técnico 26.1.1): si su ruta no llega antes de la primera toma de posesión, se le avisa a la sesión de revisión.
- **Sensible:** la jurisdicción decide ante qué autoridad se responde. Prioridad media.
- Partida de [T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md) por la sesión de revisión en la PR #461, 2026-12-24.
