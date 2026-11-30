---
id: T1-109
titulo: Web: un rol reservado no habilitado se muestra como aviso de asignación de roles, no como sesión vencida
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-113]
requisitos: []
requiere_humano: false
---

## Objetivo

Que la web distinga el 403 `rol-reservado-no-habilitado` del 401. El contrato lo fija el consumidor (esta tarea y T1-113, por analogía con el ADR 0012 §1); lo emite el verificador de identidad en T1-112, que depende de esta. Hoy el usuario con un rol reservado mal asignado cae una y otra vez en «Tu sesión venció».

## Criterio de aceptación

- `apps/web` conecta el aviso que expone T1-113 en `SesionDelCliente`: ante ese 403, la web muestra un aviso propio («Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles») y no reinicia la sesión.
- Test de pantalla y e2e del caso, con la API simulada devolviendo el 403 con ese código (no espera a T1-112).

## Fuentes

- Revisión de la PR #116 (sesión de revisión); revisión de la PR #126; T1-113 y T1-112.

## Notas

- Creada por T1-104 (2026-11-30).
- Ajustada en la revisión de la PR #126: dependía de T1-103 (humana y sin hacer), lo que rompía la regla de T0-30 (instrucción 9) y el ADR 0012 (ninguna automática depende de una humana). Ahora depende de T1-113 y fija el contrato del lado del consumidor.
