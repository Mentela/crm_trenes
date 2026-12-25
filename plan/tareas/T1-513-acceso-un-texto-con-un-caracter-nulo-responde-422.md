---
id: T1-513
titulo: Acceso: un texto con un carácter nulo responde 422
etapa: 1
modulo: modulos/acceso
estado: lista
depende: [T1-502]
requisitos: [REQ-ACC-001]
requiere_humano: false
---

## Objetivo

Un texto con el carácter U+0000 responde 500 en las rutas de acceso, porque PostgreSQL no lo admite. No queda nada guardado, pero quien lo carga no sabe qué corregir. Ya pasaba antes de [T1-502](T1-502-acceso-clasificar-los-textos-escritos-a-mano-que-quedan-en-la-auditoria.md).

## Criterio de aceptación

- Las rutas que reciben texto responden 422 y dicen en qué campo está. No se guarda nada.
- Tests por ruta, atendidos con `crm_app`; un caso por cada recurso del módulo. `pnpm verificar` en verde.

## Fuentes

- REQ-ACC-001.

## Notas

- Orden: prioridad baja.
- Si pasa en otros módulos, se anota y se propone una tarea para cada uno: esta es solo de acceso.
- Pedida por la sesión de revisión en la PR #528, 2026-12-25.
