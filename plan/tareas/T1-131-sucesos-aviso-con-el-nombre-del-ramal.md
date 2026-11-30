---
id: T1-131
titulo: Sucesos: el resultado del aviso nuevo muestra el nombre del ramal y no su id
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-65]
requisitos: []
requiere_humano: false
---

## Objetivo

Después de registrar un aviso, la pantalla muestra la ubicación con el id del ramal («Ramal c3, km 12,400») en lugar de su nombre. Lo encontró la revisión de la PR #140 (T1-65). El e2e de la web fija ese texto equivocado.

## Criterio de aceptación

- El resultado del aviso nuevo (`src/web/AvisoNuevo.tsx`) muestra el nombre del ramal. Lo toma del catálogo que ya carga el formulario (`obtenerRamales`). Si el ramal no está en el catálogo, muestra el id con una aclaración. Test del componente.
- Alcance ampliado: la aserción de `apps/web/e2e/sucesos.spec.ts` que hoy espera «Ramal c3» pasa a esperar el nombre del ramal. Solo se cambia esa aserción (ver `plan/decisiones.md`).
- El e2e de sucesos pasa.

## Fuentes

- Revisión de la PR #140 (T1-65), 2026-11-30. REQ-SUC-001 (la ubicación es por ramal y km).

## Notas

- Creada por T1-128 (2026-11-30).
