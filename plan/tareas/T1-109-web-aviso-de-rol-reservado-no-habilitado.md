---
id: T1-109
titulo: Web: un rol reservado no habilitado se muestra como aviso de asignación de roles, no como sesión vencida
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-103]
requisitos: []
requiere_humano: false
---

## Objetivo

Que la web distinga el 403 `rol-reservado-no-habilitado` (de T1-103) del 401. Hoy el usuario con un rol reservado mal asignado cae una y otra vez en «Tu sesión venció».

## Criterio de aceptación

- Ante ese 403, la web muestra un aviso propio («Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles») y no reinicia la sesión.
- Test de pantalla y e2e del caso.

## Fuentes

- Revisión de la PR #116 (sesión de revisión); T1-103.

## Notas

- Creada por T1-104 (2026-11-30).
