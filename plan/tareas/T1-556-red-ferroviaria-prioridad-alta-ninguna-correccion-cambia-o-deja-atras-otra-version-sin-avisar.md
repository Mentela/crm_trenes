---
id: T1-556
titulo: Red ferroviaria: prioridad alta: ninguna corrección cambia o deja atrás otra versión sin avisar
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-517]
requisitos: [REQ-RED-010, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Después de [T1-517](T1-517-red-ferroviaria-prioridad-alta-despues-de-correr-un-tramo-los-km-se-comparan-en-una-misma-numeracion.md) quedan casos en que corregir un extremo de un segmento, con un tramo invertido en el medio, cambia otra versión o la deja como estaba, responde 201 y no lo dice. El acta que se registre después congela el error. **Tiene que estar antes de la primera toma de posesión y antes de cargar la red real.**

## Criterio de aceptación

- **Queda atrás.** Tramos 10-20 y 20-30, segmento 20 a 30 desde el 01-01. El 20-30 se invierte el 01-05. `cambio` desde el 10-05 con `kmDesde` 10. Después, `mal-cargado` de la primera versión, leída al 05-05, con `kmHasta` 28: hoy da 201 y la última sigue 10 a 30. Al revés da 422. `exigirQueNoLesLlegue` sale sin comparar.
- **Cambia de más.** Tramos 1-7 y 7-14, clase 5 a 7 desde el 01-01. El 1-7 pasa a 7-1 el 10-05. `cambio` desde el 01-06 a 14-7 y, sobre la versión 3 a 1, `cambio` desde el 15-05 con `kmHasta` 7: hoy da 201 y junio queda 14 a 1.
- **Regla:** con una inversión en el medio, si otra versión cambiaría, o si comparte el punto que se corrige y quedaría como estaba, 422 sin guardar nada. El mensaje dice qué versión y qué días. Se sugiere un control final sobre el resultado del ensayo, por punto de la vía y por día, en lugar de otro caso particular.
- **La misma carga se reconoce siempre:** también con dos tramos vecinos invertidos el mismo día y una corrección en el medio (`delEntero`), y con un segmento que abarca un hueco (`enterasEn`).
- **Lo publicado coincide con lo guardado:** `corregidos`, `kmPorNumeracion` y el evento dicen lo que quedó, también en qué extremo cambió con `mal-cargado`. Hoy `faltanDias` mira solo los días.
- Sin tramos corridos, las correcciones dan lo mismo que antes: la nota lo muestra con una comparación al azar. Cuenta también cuántas correcciones válidas se rechazan de más.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5.2; REQ-RED-010 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Lo congelado en un acta confirmada no cambia en ninguno de estos casos, y con un acta registrada sin confirmar la corrección da 409. El riesgo es registrarla después.
- Decidida por la sesión de revisión en la PR #543, 2026-12-28.
