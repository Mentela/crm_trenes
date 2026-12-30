---
id: T1-618
titulo: Red ferroviaria: un eje nuevo da de baja los puntos fijos de sus extremos
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-422]
requisitos: [REQ-RED-024, REQ-RED-025]
requiere_humano: true
---

## Objetivo

Al cargar un eje nuevo después de correr un tramo, los puntos fijos de los extremos del eje anterior siguen vigentes y el tramo queda sin calibrar. **Va antes de cargar la red real.**

## Criterio de aceptación

- El eje nuevo da de baja, desde su fecha, solo los puntos fijos de los extremos del anterior, nunca los de obra. Las lecturas anteriores no cambian.
- Tests: de 0 a 10 pasa a 5 a 15, una inversión en el lugar y un punto de obra en el medio.
- Si no se distingue un extremo de un punto de obra, se consulta a la sesión de revisión antes de escribir código.
- Una fila en `fines_adelantados_de_responsables` que no mueve el fin se rechaza al cerrar la transacción, con un trigger diferido en una migración nueva, como en 0022 y 0028. Con test.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-024 y REQ-RED-025.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #613, 2026-12-29, por delegación.
