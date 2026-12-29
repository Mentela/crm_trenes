---
id: T1-621
titulo: Red ferroviaria: los límites de un patio y los de la concesión se miran por período
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-420]
requisitos: [REQ-RED-007, REQ-RED-012]
requiere_humano: true
---

## Objetivo

La regla que impide extender un patio más allá del límite de la concesión tiene casos raros mal resueltos: no deja deshacer un error, no mira los días en que rige cada cosa y no siempre avisa. Los encontró la sesión de revisión en la PR #616. **Va antes de la primera toma de posesión y antes de la ruta que desafecta un tramo ([T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md)).**

## Criterio de aceptación

- **Deshacer:** una corrección puede volver a un valor que esa estación ya tuvo registrado en la misma numeración. Pasar antes por `estacion` no hace olvidar lo que el patio ocupaba afuera. Si no cierra, se le propone otra regla a la sesión de revisión antes de escribir código.
- **Por período:** los límites de la concesión y los tramos se miran dentro de los días en que vale la corrección, con su `vigenteHasta`. Un límite que empezó después no frena corregir días anteriores, y con un tramo desafectado una corrección desde la víspera no agranda el patio afuera.
- **Aviso al correr:** si el km del patio está en otro tramo que ya se corrió, el último frena si un límite queda fuera de la red. Caso: tramos de 0 a 1 y de 1 a 10, patio de 0 a 2 con el km en 1,6, los dos corridos 0,5. El test de los huecos sigue igual: son dos casos distintos.
- **Qué es «afuera»:** el km y los límites usan la misma regla. Con el límite de la concesión al principio del ramal hoy se contradicen: del km 10 al 9, afuera, da 201, y al 11, adentro, 422.
- **Mensajes:** repetir desde un día anterior el km que ya rige no da un 422 con una fecha que termina en 409.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-007 y REQ-RED-012; contrato 6.2.1; reglamento operativo art. 14.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #616, 2026-12-29, por delegación.
