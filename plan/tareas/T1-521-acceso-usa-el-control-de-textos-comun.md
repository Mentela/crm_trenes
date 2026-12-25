---
id: T1-521
titulo: Acceso usa el control de textos común
etapa: 1
modulo: modulos/acceso
estado: lista
depende: [T1-520]
requisitos: [REQ-ACC-001]
requiere_humano: false
---

## Objetivo

Cuando el control de textos esté montado en la API para todos los módulos ([T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md)), la copia que tiene acceso sobra. Dos copias se van separando con el tiempo.

## Criterio de aceptación

- Acceso no tiene función ni gancho propios: usa los comunes.
- Sus tests por ruta siguen exigiendo lo mismo. Si para eso necesitan montar el control común, la nota dice cómo.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- REQ-ACC-001.

## Notas

- Prioridad baja: no cambia lo que hace el sistema.
- Pedida por la sesión de revisión en la PR #531, 2026-12-25.
