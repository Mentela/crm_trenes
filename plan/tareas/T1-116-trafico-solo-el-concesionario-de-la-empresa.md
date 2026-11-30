---
id: T1-116
titulo: Tráfico: solo el concesionario dueño de la decisión la edita y la comunica, y el rol se controla antes que el cuerpo
etapa: 1
modulo: modulos/trafico
estado: lista
depende: [T1-92]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar dos huecos de `exigirConcesionario` que encontró la revisión de la PR #132 (T1-92). Esta comunicación va ante la autoridad, así que la integra una persona.

## Criterio de aceptación

- `exigirConcesionario` (`src/aplicacion/comun.ts`) exige `usuario.empresa === fila.empresa_id` y rechaza a quien, además de `concesionario`, tenga el rol `subcontratista` u `operador`. Tests HTTP:
  - un concesionario de otra empresa recibe 403;
  - un usuario con `["subcontratista", "concesionario"]` recibe 403.
- En el alta (`decisiones.ts`), un usuario sin permiso recibe 403 antes de que se valide el cuerpo. Si el orden actual es deliberado (la nota de T1-92 lo dice), se deja escrito en Notas por qué, con el artículo o la buena práctica que lo justifica.

## Fuentes

- Revisión de la PR #132 (sesión de revisión, 2026-11-30); REQ-TRA-002.

## Notas

- Creada por T1-115 (2026-11-30).
