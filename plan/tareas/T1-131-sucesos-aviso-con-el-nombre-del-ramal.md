---
id: T1-131
titulo: Sucesos: el resultado del aviso nuevo muestra el nombre del ramal y no su id
etapa: 1
modulo: modulos/sucesos
estado: hecha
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
- Plan (2026-12-15): función pura `nombreDelRamal(lineas, id)` en `src/web/modelo.ts` que busca el ramal en el catálogo que ya cargó el formulario (`obtenerRamales`); `Resultado` de `AvisoNuevo.tsx` la recibe por props. Tests de modelo y de componente primero (REQ-SUC-001), después el código.
- Hecho: el resultado dice «Ramal C3, km 12,400». Si el nombre del catálogo ya empieza con «Ramal» no se repite; si el ramal no está en el catálogo, dice «Ramal con id x9 (no figura entre los ramales de tu alcance)». No se tocó el reintento, las regiones vivas ni el foco de T1-105.
- e2e: solo cambió la aserción «Ramal c3, km 12,400» → «Ramal C3, km 12,400» de `apps/web/e2e/sucesos.spec.ts` (alcance ampliado de `plan/decisiones.md`). REQ-SUC-001 ya estaba en `hecho`; no hay requisitos nuevos.
- Revisión (2026-12-15): faltaba cubrir el límite de palabra de la regla «no repetir Ramal» (la mutación `/^ramal\s/i` → `/^ramal/i` sobrevivía). Se sumó en `src/web/modelo.test.ts` el caso REQ-SUC-001 con un ramal «Ramallo», que debe mostrarse «Ramal Ramallo»; falla con la mutación y pasa con el código actual, que no cambió.
