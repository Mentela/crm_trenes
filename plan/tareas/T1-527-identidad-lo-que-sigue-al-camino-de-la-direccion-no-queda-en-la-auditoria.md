---
id: T1-527
titulo: Identidad: lo que sigue al camino de la dirección no queda en la auditoría
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: [T1-404, T1-523]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Al rechazar un acceso, y al auditar la lectura de una ruta reservada, identidad guarda la dirección sin la consulta, porque un filtro puede llevar el nombre de una persona. La corta solo en `?` (`sinQuery`, dos usos en `plataforma/identidad/src/plugin.ts`). Si la dirección separa la consulta con `#`, o viene en forma absoluta, lo que sigue queda en la auditoría, que no se puede corregir, y en el `instance` del error. **Tiene que estar antes de cargar datos reales, de cualquier módulo.**

## Criterio de aceptación

- Los dos usos guardan solo el camino: sin `?`, sin `#`, y sin el esquema ni el servidor si la dirección es absoluta. Una dirección que no se puede leer no rompe el rechazo ni la auditoría.
- Tests por la red, vistos en rojo antes, para el `instance` de un 401 y de un 403 y para la auditoría de una ruta reservada, con `?`, con `#` y en forma absoluta.
- La dirección que ya se guardaba bien no cambia. Los asserts existentes no se aflojan. `pnpm verificar` en verde.
- La API tiene la misma función (`apps/api/src/direccion.ts`). La nota dice si conviene una sola en `plataforma/nucleo`; no se cambia otro módulo en esta tarea.

## Fuentes

- Ley 25.326, arts. 4 y 9; técnico 9.2.6; contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- Prioridad media. Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión en la PR #538, 2026-12-25.
