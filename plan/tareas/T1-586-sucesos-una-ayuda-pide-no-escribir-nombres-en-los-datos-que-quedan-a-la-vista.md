---
id: T1-586
titulo: Sucesos: una ayuda pide no escribir nombres de personas en los datos que quedan a la vista
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-567]
requisitos: [REQ-SUC-004, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

El tren, la locomotora, el origen, el destino, el clima y los vagones de un suceso se escriben a mano y su valor vigente sale en claro en las exportaciones. También el tren del vínculo con un convenio de pasajeros, que además no se edita: un nombre escrito ahí no se puede sacar. Ninguna pantalla avisa que no hay que escribir nombres. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Una ayuda visible, sin tener que pasar el puntero, dice que no se escriban nombres de personas en el tren, la locomotora, el origen, el destino, el clima, el estado de los vagones y el tren del convenio.
- Aparece en el alta y en la edición, en cada pantalla que cargue uno de esos datos. Si alguno todavía no tiene pantalla, la nota dice cuál.
- En el tren del convenio dice además que después no se puede cambiar.
- Está ligada a su campo para un lector de pantalla y no bloquea el guardado.
- Tests de los componentes y e2e. Los asserts existentes no se aflojan. `pnpm verificar` y e2e en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #592, 2026-12-29, por delegación.
