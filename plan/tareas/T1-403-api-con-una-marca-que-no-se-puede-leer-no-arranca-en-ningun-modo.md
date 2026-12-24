---
id: T1-403
titulo: API: con una marca que no se puede leer no arranca en ningún modo
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-385, T1-402]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-385](T1-385-api-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md), fuera de producción la API sigue si la marca existe y no la puede leer (42501). Alcanza con que `NODE_ENV` esté mal y la marca de producción se haya creado sin los permisos para que migre la base de producción. El control tiene que fallar cerrado.

## Criterio de aceptación

- Fuera de producción, si la marca existe y no se puede leer, la API no arranca y no migra. El mensaje dice qué permiso falta y cómo darlo.
- Sin la marca sigue arrancando, como hoy.
- Una base cargada con [T1-402](T1-402-datos-de-prueba-la-aplicacion-puede-leer-la-marca-de-pruebas.md) arranca en desarrollo. Un test por caso; ninguno existente se afloja.
- `apps/api/README.md` al día. `pnpm verificar` en verde.

## Notas

- **Sensible:** cambia el arranque. Lo pidió la sesión de revisión en la PR #424, 2026-12-24.
