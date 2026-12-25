---
id: T1-478
titulo: Bienes: prioridad alta: sacar el congelamiento del inventario inicial en un solo paso
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-476, T1-477, T1-481]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-476](T1-476-bienes-prioridad-alta-otra-persona-confirma-el-congelamiento-del-inventario-inicial.md) deja la ruta de un solo paso para no romper la carga de datos de prueba. Una vez que [T1-477](T1-477-datos-de-prueba-prioridad-alta-congelar-el-inventario-inicial-con-dos-personas.md) y los tests de la API ([T1-481](T1-481-api-prioridad-alta-los-tests-del-acta-congelan-bienes-con-dos-personas.md)) usan las dos personas, hay que sacarla: mientras esté, una sola persona puede congelar. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- No queda ninguna ruta ni función exportada que congele sin la confirmación de otra persona. La base tampoco lo permite.
- Los asserts que hoy congelan en un paso pasan a hacerlo con el pedido y la confirmación, sin ser más débiles, y la PR los lista uno por uno. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** el congelado no tiene vuelta atrás.
- Pedida por la sesión de revisión en la PR #482, 2026-12-25.
