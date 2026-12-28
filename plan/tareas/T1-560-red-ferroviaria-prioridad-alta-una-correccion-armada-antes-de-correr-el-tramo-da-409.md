---
id: T1-560
titulo: Red ferroviaria: prioridad alta: una corrección armada antes de correr el tramo da 409
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-556]
requisitos: [REQ-RED-010, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Si un segmento cubre un tramo entero, su `versionId` no cambia al invertir el tramo. Quien leyó los km antes manda la corrección en la numeración vieja y el sistema la toma en la de hoy. Apareció con [T1-517](T1-517-red-ferroviaria-prioridad-alta-despues-de-correr-un-tramo-los-km-se-comparan-en-una-misma-numeracion.md): antes esos días quedaban bien. **Tiene que estar antes de la primera toma de posesión y antes de cargar la red real.**

## Criterio de aceptación

- El ejemplo da 409 y no guarda nada: tramo 0-10, A lee, B lo invierte desde el 01-05, A manda `mal-cargado` con `kmHasta` 7. Hoy da 201 y hasta el 01-05 queda 3 a 10, cuando se pidió 0 a 7.
- Vale también al partir, y para toda escritura que lea los km en la numeración de hoy. La nota lista cuáles son y qué se hizo con cada una.
- Quien vuelve a leer y manda el pedido con los km de hoy, puede guardarlo.
- Test de los dos pedidos a la vez: el corrimiento y la corrección.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5.2; REQ-RED-010 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #543, 2026-12-28.
