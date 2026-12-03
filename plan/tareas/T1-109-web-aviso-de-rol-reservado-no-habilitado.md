---
id: T1-109
titulo: Web: un rol reservado no habilitado se muestra como aviso de asignación de roles, no como sesión vencida
etapa: 1
modulo: apps/web
estado: hecha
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

- Hecha (2026-11-30). Plan y resultado:
  - `apps/web/src/sesion/cliente.ts`: `sesionDelCliente(sesion)` arma lo que `conectarSesion` necesita (sale de `main.tsx` para poder probarlo) y conecta `alRolNoHabilitado` de T1-113 con el aviso; el 401 sin renovación sigue venciendo la sesión.
  - `apps/web/src/sesion/rolNoHabilitado.ts`: estado del aviso (como `pwa/version.ts`) con lógica pura `rolNoHabilitadoVigente`: rige para el mismo usuario con los mismos roles y empresa con los que la API respondió el 403. Si corrigen la asignación, el token renovado trae otros claims y el aviso se va solo; otro usuario de la pestaña no lo hereda; al quedar sin sesión `main.tsx` lo olvida.
  - `apps/web/src/sesion/AvisoDeRolNoHabilitado.tsx` (+ `rol-no-habilitado.css`): franja bajo la cabecera de la shell, como la de «Sin conexión» pero en tono alerta, con `role="alert"` y el texto fijado («Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles»). No navega al acceso ni toca la sesión.
  - Tests: `src/sesion/rolNoHabilitado.test.tsx` (pantalla con el cliente HTTP real de `@crm/ui` y `fetch` simulado: 403 con el código → aviso sin `vencer` ni `renovar`; 403 con otro código → nada; 401 → sesión vencida sin aviso; vigencia por usuario, roles y empresa) y `e2e/rol-no-habilitado.spec.ts` a 375 y 1280 px con axe y sin scroll horizontal, con `/api/salud` simulada devolviendo el 403.
  - La tarea no tiene requisitos (`requisitos: []`): los tests no llevan REQ en el título y no cambia ningún `Estado:`.
  - Revisión: la sesión no tenía herramienta de subagentes; se hizo con los roles de `revisor-codigo` y `revisor-ui` sobre el diff. Hallazgo corregido: la asignación también se puede corregir cambiando la empresa del usuario, así que la vigencia del aviso compara la empresa además de los roles.
  - Pendiente fuera de alcance (para otra tarea): la tarjeta del servidor del panorama muestra «Sin conexión con el servidor» ante cualquier error de `/api/salud`, también ante este 403; el aviso de roles ya dice la causa, pero esa tarjeta podría distinguir el 403.
