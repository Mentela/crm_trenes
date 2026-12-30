---
id: T1-572
titulo: Web: los avisos de operación en Panorama
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-571]
requisitos: []
requiere_humano: true
---

## Objetivo

Que quien tiene el rol `administracion` vea al entrar los avisos de operación. Con esto se puede dejar de revisar a mano todos los días la cola `exportacion.completa.limpiar-restos`.

## Criterio de aceptación

- Panorama muestra los avisos abiertos y los resueltos hace poco: qué pasó, en qué máquina y ruta, desde cuándo y cuándo se revisó por última vez.
- **Los pide una vez, al entrar, y no repite solo cada tanto:** cada consulta de ese rol se audita y toma la cabeza de la cadena. Un botón los vuelve a pedir.
- Si la última revisión de uno abierto pasó hace más de una hora, avisa que ese worker puede estar apagado.
- Se puede cerrar a mano el de una máquina dada de baja, eligiendo el motivo.
- Los otros roles no lo ven, y la pantalla no lo pide por ellos.
- Tests de los estados (cargando, vacío, con error, con datos) y e2e. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md); Ley 25.326, art. 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Recomendada por la sesión de revisión en la PR #580, 2026-12-28, y decidida por Lorenzo al integrar la de T1-577.
