---
id: T1-390
titulo: Web: prioridad alta: los avisos de STC y tráfico le llegan a una persona
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-389, T1-396, T1-397]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Los avisos de STC y de tráfico quedan guardados y auditados, pero nadie los ve: ninguna pantalla los muestra. Un vencimiento puede pasar sin que nadie se entere.

## Criterio de aceptación

- El rol `concesionario` ve en Panorama, sin buscarlos, los avisos sin resolver de STC y de tráfico de su empresa, de las rutas de T1-387 y T1-388. Lo vencido va primero.
- Cada aviso dice la línea, qué falta, la fecha y los días que faltan o que pasaron. Lo vencido se distingue con texto, no solo con color.
- Los otros roles no los ven ni los piden.
- Si una de las dos lecturas falla, la pantalla lo dice y ofrece reintentar. Nunca muestra «sin avisos» cuando no pudo leer.
- Estados de carga, vacío y error; axe sin violaciones a 375 y 1280. e2e con un aviso vencido, uno por vencer y una lectura que falla.
- Con esto en verde, REQ-STC-002 y REQ-TRA-002 pasan a `Estado: hecho` si cada parte de su criterio tiene su test.

## Fuentes

- Contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; anexo IV 5.5.
- `docs/diseno/layout-panel.md`.

## Notas

- **Sensible, prioridad alta:** es el último paso para que un vencimiento de STC no pase inadvertido.
- Depende de [T1-396](T1-396-api-prioridad-alta-pasa-la-toma-de-posesion-a-los-avisos-de-stc.md), para que una TdP postergada no deje avisos viejos sin resolver, y de [T1-397](T1-397-api-la-decision-y-los-avisos-de-trafico-siguen-disponibles-en-modo-degradado.md), para poder leer los avisos de tráfico de una línea degradada. Si el ADR 0023 se rechaza, se saca esa dependencia y la pantalla dice que esos avisos no se pueden leer.
- Mandar los avisos por correo o por otro medio no entra acá: necesita decidir el medio y los destinatarios.
