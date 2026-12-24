---
id: T1-413
titulo: Tráfico: quitar la lista de tareas que el worker ya no usa
etapa: 1
modulo: modulos/trafico
estado: lista
depende: [T1-389]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) el worker arma los avisos con `crearTareasDeTrafico`, que recibe los datos de la concesión. El módulo conserva la lista `tareas`, sin esos datos, y su `SPEC.md` y sus comentarios dicen que es la que corre. Si alguien la vuelve a registrar, faltan avisos.

## Criterio de aceptación

- `modulos/trafico/src/worker.ts` deja de exportar `tareas` y sus comentarios no la nombran.
- Los tests que usen la lista pasan a armar la tarea con `crearTareasDeTrafico` y conservan sus asserts. Si alguno cambia, la PR lo explica.
- `SPEC.md` (línea 25 y la tabla de archivos) dice que `apps/worker` registra lo que arma `crearTareasDeTrafico`.
- Ningún aviso cambia de texto, de día ni de destinatario. `pnpm verificar` en verde.

## Notas

- **Sensible** por el módulo que toca. No cambia el comportamiento.
- Seguimiento de la PR #434.
