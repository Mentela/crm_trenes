---
id: T1-43
titulo: Bienes: importación de los anexos 1 a 3 con origen, duplicados y coordenadas DMS
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-42]
requisitos: [REQ-BIE-002]
requiere_humano: false
---

## Objetivo

Importar los anexos 1 a 3 del PBCP de cada línea como bienes, sin descartar filas y con un informe de lo que no se pudo ubicar o está duplicado.

## Criterio de aceptación

- Cada fila queda como bien con su origen (línea, anexo, página y fila); los duplicados (misma patente, o mismo nombre y coordenadas) y las filas sin ubicar se marcan sin descartarlas.
- Las coordenadas DMS se convierten a decimales y se guardan junto a las originales.
- Los equipos que no figuran en los anexos (consulta 111) no se dan de alta como transferidos.
- Importar dos veces el mismo archivo no duplica bienes; los fixtures son extractos de los anexos públicos.
- Cada bien importado lleva la empresa de quien importa y su línea; importar a una línea fuera de su alcance se rechaza (`exigir()` sobre la línea).
- Pasa REQ-BIE-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- PBCP de cada línea, art. 3.1 y anexos 1 a 3; circular 2, consulta 34; circular 5, consulta 111

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
