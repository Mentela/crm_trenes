---
id: T1-139
titulo: Plan: seguimientos de las revisiones de las PR 157 a 161
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan los seguimientos que dejaron las revisiones de las PR #157 (T1-32), #158 (T1-34), #159 (T1-35), #160 (T1-36) y #161 (T1-37) de sucesos.

## Criterio de aceptación

- Se amplía T1-66 (`apps/web`): monta todas las páginas de sucesos (`paginasDelModulo`) y actualiza el inventario de su test.
- Tareas nuevas:
  - T1-140 (`modulos/sucesos`): datos reservados del detalle con una consulta por sección y enlaces de teléfono según WCAG 2.5.3 (PR #161).
  - T1-141 (`modulos/sucesos`): estadística de convenios y estado de situación reproducibles al corte (PR #157 y #158).
  - T1-142 (`modulos/sucesos`): recurrencia por paso a nivel, antecedentes truncados, fila del registro al corte y parte diario sin tope (PR #159 y #160).
  - T1-143 (`plataforma/informes`, humana): `emitir` registra, audita y publica en la transacción del llamador (PR #158).
  - T1-144 (`modulos/sucesos`): el estado de situación usa la emisión transaccional de T1-143 (PR #158).
  - T1-145 (`apps/worker`): registrar las tareas de T1-36 (parte sin enviar y remisión del registro) (PR #160).
- Quedan en `plan/decisiones.md`, en Pendientes, las tres interpretaciones de plazo y ubicación de T1-32, T1-35 y T1-36 a validar con el asesor o Seguridad Operacional.
- Las tareas que crea quedan `lista`; esta, `hecha` al integrarse.
- `pnpm tareas` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones de las PR #157, #158, #159, #160 y #161 (2026-11-30).

## Notas

- Creada por la sesión del orquestador el 2026-11-30. Empieza en T1-139 porque la PR #153 (T1-128, sin integrar) reserva T1-128 a T1-138.
