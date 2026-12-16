---
id: T1-344
titulo: Auditoría: el ayudante de los tests del ancla espera a ver la sesión en Lock antes de darla por frenada
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Sacar una carrera de un test. En CI de la PR #357 (T1-328, que no toca auditoría; run 49844899717) falló `plataforma/auditoria/src/ancla.test.ts:574`, en el caso «REQ-PLA-003: con crm_app, si un registro de la cola confirmada después de la foto se alteró antes de tomar_cabeza(), no ancla ni publica». Recibió `espera: null` y esperaba `"Lock"`. Corrido aparte en `desarrollo` (`ebe2311`), pasa 8 de 8 veces.

La causa está en el ayudante `sesionesFrenadasPor` (`:492-505`). Devuelve las filas de `pg_stat_activity` apenas la sesión del ancla aparece en `pg_blocking_pids(pid)`. Pero el bloqueo se ve antes de que `wait_event_type` pase a `'Lock'`: con la máquina cargada, la foto sale con `espera: null`.

## Criterio de aceptación

- `sesionesFrenadasPor` devuelve las sesiones frenadas solo cuando `wait_event_type = 'Lock'`. Por ejemplo, con esa condición en el `where`, o volviendo a consultar mientras alguna fila tenga `espera` nula, dentro del mismo tope de vueltas.
- **Sin cambiar títulos ni asserts** de los tests de `ancla.test.ts`, incluido el de `:574`, que sigue exigiendo `espera: "Lock"`. Solo cambia el ayudante.
- Se demuestra que la carrera ya no aparece. Por ejemplo, con una variante del ayudante que demore artificialmente el cambio a `Lock`, o corriendo el test con la CPU cargada al menos 20 veces seguidas sin fallar. La PR anota cuál usó.
- `pnpm verificar` en verde.

## Fuentes

- CI de la PR #357, run 49844899717, job 153588090901 (2026-12-16).
- ADR 0020 (punto 1, enmienda del 2026-12-15); REQ-PLA-003.

## Notas

- Creada el 2026-12-16 por la sesión principal, dentro de [T1-339](T1-339-plan-seguimientos-de-las-pr-341-a-353.md).
- Es humana porque `plataforma/auditoria` siempre lo es. Ninguna automática depende de ella.
