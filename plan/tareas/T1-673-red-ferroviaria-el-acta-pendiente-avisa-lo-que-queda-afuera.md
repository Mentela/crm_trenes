---
id: T1-673
titulo: Red ferroviaria: el acta pendiente avisa lo que queda afuera
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-611]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

El acta congela lo que rige el día de la toma de posesión. Lo cargado con vigencia desde un día después queda afuera, y hoy nada lo avisa. Confirmada el acta, no se puede agregar.

## Criterio de aceptación

- El acta pendiente cuenta, por tipo, lo cargado que empieza a regir después de su fecha y queda afuera: pasos a nivel, obras de arte, estaciones, límites y responsables (tests, uno por tipo).
- Muestra las estaciones sin ubicar, con el motivo: todavía no rige, ya no rige o no tiene km (test).
- No dice «más allá de un límite» de un patio que sí se congela porque el límite lo cruza (test).
- Es un aviso: no impide confirmar. No cambia lo que se congela ni la huella (test).
- Tests por ruta, atendidos con `crm_app`. OpenAPI y `SPEC.md` al día.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-022; contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7

## Notas

- **Sensible, prioridad media, antes de la primera toma de posesión.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Va antes de [T1-625](T1-625-red-ferroviaria-prioridad-alta-revisar-los-textos-antes-de-registrar-el-acta.md), que lo muestra en la pantalla.
- Pedida por la sesión de revisión al leer la PR #661, 2026-12-31.
- Ajustada el 2026-12-31 por [T2-122](T2-122-plan-partida-de-t2-17-y-seguimientos-de-la-pr-673.md): las estaciones sin ubicar llevan su motivo.
