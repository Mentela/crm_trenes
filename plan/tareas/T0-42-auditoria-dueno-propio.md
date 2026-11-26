---
id: T0-42
titulo: Auditoría: dueño propio, SECURITY DEFINER y la aplicación sin UPDATE ni DELETE
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T0-40, T0-41]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Tercera parte del [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md) y primer criterio original de T0-36: que la aplicación de verdad no pueda tocar la auditoría.

## Criterio de aceptación

- REQ-PLA-003: migración nueva que pasa la propiedad de las tablas y funciones de `auditoria` a `crm_auditoria`; `encadenar()` y `tomar_cabeza()` son `SECURITY DEFINER` con `set search_path = pg_catalog, auditoria`.
- REQ-PLA-003: grants explícitos a `crm_app` (INSERT y SELECT en `registro`, EXECUTE en `encadenar` y `tomar_cabeza`, nada en `cabeza`), sin privilegios por defecto. Test como `crm_app`: `has_table_privilege` de UPDATE y DELETE da falso sobre `registro` y `cabeza`, y `auditar()` sigue funcionando.
- REQ-PLA-003: `proteger_cabeza` deja pasar solo `current_user = crm_auditoria`. Test: como `crm_app`, `set_config(<marca>)` seguido de `update auditoria.cabeza` es rechazado.
- El test «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza» actúa como `crm_auditoria` y sigue afirmando que solo el anclaje externo delata esa reescritura.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); notas de bloqueo de T0-36.

## Notas

- Creada por la sesión principal el 2026-11-26 al aceptar el ADR 0011.
