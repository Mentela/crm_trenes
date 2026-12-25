---
id: T1-519
titulo: Núcleo: la función que dice qué textos no admite la base
etapa: 1
modulo: plataforma/nucleo
estado: lista
depende: [T1-513]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: false
---

## Objetivo

PostgreSQL no admite el carácter U+0000, y un surrogate UTF-16 sin pareja se guarda cambiado y sin aviso, o da un error si va a `jsonb`. [T1-513](T1-513-acceso-un-texto-con-un-caracter-nulo-responde-422.md) lo resolvió para acceso con una función propia. El mismo problema está en los demás módulos: para no copiarla en cada uno, la función pasa a la plataforma.

## Criterio de aceptación

- `@crm/nucleo` exporta la función pura que, con una entrada y su esquema, dice qué campos tienen un texto que la base no admite, y el error 422 `texto-no-admitido` con esos campos, sin repetir lo recibido. Hace lo mismo que la de acceso.
- Si el esquema usa algo más que `properties` e `items` (`oneOf`, `anyOf`, `allOf`, `$ref`), lo recorre o falla con un error claro: no lo pasa por alto en silencio.
- Tests de la función, con objetos anidados, listas y un cuerpo que es solo un texto. No cambia ningún módulo. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- Prioridad baja por el 500, pero **tiene que estar antes de cargar datos reales de sucesos**, junto con [T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md).
- Pedida por la sesión de revisión en la PR #531, 2026-12-25. Se partió en tres porque cada tarea toca un solo módulo: esta, el montaje en la API ([T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md)) y el cambio en acceso ([T1-521](T1-521-acceso-usa-el-control-de-textos-comun.md)).
