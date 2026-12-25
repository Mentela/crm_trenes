---
id: T1-412
titulo: STC: quitar la lista de tareas que el worker ya no usa
etapa: 1
modulo: modulos/stc
estado: lista
depende: [T1-389]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) el worker arma los avisos con `crearTareasDeStc`, que recibe los datos de la concesión. El módulo conserva la lista `tareas`, sin esos datos, y su `SPEC.md` y sus comentarios dicen que es la que corre. Si alguien la vuelve a registrar, faltan avisos.

## Criterio de aceptación

- `modulos/stc/src/worker.ts` deja de exportar `tareas` y sus comentarios no la nombran.
- `src/http/sistemas.test.ts` usa la lista: pasa a armar la tarea con `crearTareasDeStc` y conserva sus asserts. Si alguno cambia, la PR lo explica.
- `SPEC.md` (línea 22 y la tabla de archivos) dice que `apps/worker` registra lo que arma `crearTareasDeStc`.
- Ningún aviso cambia de texto, de día ni de destinatario. `pnpm verificar` en verde.

## Notas

- **Sensible** por el módulo que toca. No cambia el comportamiento.
- Seguimiento de la PR #434.
