---
id: T1-613
titulo: Red: el km de una estación se corrige desde su primer día
etapa: 1
modulo: plataforma/red
estado: lista
depende: [T1-528]
requisitos: [REQ-RED-012]
requiere_humano: true
---

## Objetivo

Una estación cargada con un km equivocado no se puede corregir desde el principio: `plataforma/red` no reescribe una versión que ya rigió. **Va antes de cargar la red real.**

## Criterio de aceptación

- La versión equivocada no se reescribe: queda marcada como mal cargada, con motivo y autor, y la reemplaza otra desde el mismo día.
- Solo hasta el acta, y nunca con una pendiente.
- Si cambia los contratos que usan otros módulos, primero se escribe un ADR `Propuesta` y la tarea pasa a `bloqueada`.
- Tests con `crm_app`, vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-012.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- La ruta va en otra tarea de `modulos/red-ferroviaria`, cuando esté esta.
- Decidida por la sesión de revisión en la PR #616, 2026-12-29, por delegación.
