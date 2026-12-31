---
id: T1-694
titulo: Ambiente: prioridad alta: corregir un envío sin cambiarle nada no deja dos registros
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-683, T1-670]
requisitos: []
requiere_humano: true
---

## Objetivo

Un envío rechazado del teléfono se puede abrir con «Corregir» y volver a guardar ([T1-683](T1-683-ambiente-prioridad-alta-un-numero-fuera-de-rango-no-traba-la-cola-del-telefono.md)). Hoy eso manda una clave nueva. Si el servidor ya lo había guardado y la respuesta se perdió, quedan dos registros, y un punto no se puede borrar.

## Criterio de aceptación

- Abrir con «Corregir» y guardar sin cambiar nada usa la misma clave y deja un solo registro. Test con la cola y las rutas reales: se guarda, se pierde la respuesta, el reintento da 404 porque a la persona le sacaron el ramal, y después se lo devuelven.
- Si la persona cambió algo, va con una clave nueva (test).
- «Descartar» pide confirmación y dice que se pierden el registro y sus fotos. Hoy los borra sin preguntar (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; `modulos/ambiente/src/web/`

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales y de usar la carga sin conexión en el campo.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Usa la clave que deja pasar [T1-670](T1-670-ui-la-cola-del-telefono-reintenta-sola-despues-de-un-servicio-ocupado.md).
- Si necesita un e2e, va en otra tarea de `apps/web`.
- Acordada con la sesión de revisión al leer la PR #680, 2026-12-31.
