---
id: T1-441
titulo: Datos de prueba: completar las pantallas que quedan vacías
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: [T1-380]
requisitos: []
requiere_humano: false
---

## Objetivo

Con la carga de [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md) ya se puede probar la etapa 1, pero algunas pantallas siguen vacías. La lista está en las Notas de esa tarea.

## Criterio de aceptación

- Se cargan por las rutas de la aplicación los datos de las pantallas vacías que hoy tienen ruta. Lo que no la tiene se nombra en las Notas, con la tarea que la agrega.
- Todo lo cargado dice que es de prueba. Una progresiva cita una fuente solo si la fuente la da para ese lugar.
- Repetir la carga no duplica nada, y no cambia, cierra ni firma lo de una persona, con test.
- Los tests existentes de la carga no se aflojan. `pnpm verificar` en verde.

## Notas

- Prioridad media. No frena probar la etapa 1.
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.
