---
id: T1-668
titulo: Worker: la línea de base de la red sale en la exportación sin reservados
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-611]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

[T1-611](T1-611-red-ferroviaria-prioridad-alta-el-acta-congela-toda-la-red-recibida.md) marca como reservado todo el contenido del inventario de inicio de la red, porque puede nombrar a una persona. Por eso la exportación sin datos reservados no lleva ese inventario, que es la línea de base de la red recibida. El de bienes sí sale, con «[reservado]» solo donde corresponde.

## Criterio de aceptación

- `inventarios_de_inicio.contenido` sale recortado por campo, como hace `contenidosDeBienes.ts`: los km, los tipos, las fechas y las calificaciones salen; lo escrito a mano que puede nombrar a alguien va como «[reservado]» (test por cada clase de dato).
- El motivo de una omisión y la `sal` del acta no salen en la exportación sin reservados (test).
- Un campo que el código no conoce va como «[reservado]», y un test falla si el contenido suma un campo sin decidir.
- La exportación con reservados no cambia, y su huella se puede volver a calcular (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-011; técnico 9.2.6; Ley 25.326, art. 9
- `apps/worker/src/exportacion/contenidosDeBienes.ts`, como ejemplo

## Notas

- **Sensible, prioridad media, antes de la primera entrega real.** Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- Pedida por la sesión de revisión al leer la PR #661, 2026-12-31.
