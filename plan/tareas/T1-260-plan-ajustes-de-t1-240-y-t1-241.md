---
id: T1-260
titulo: Plan: ajustes de T1-240 y T1-241
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar al plan los ajustes que pidió la sesión de revisión al aprobar la PR #251 (ya integrada), por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»): uno de T1-240 (`modulos/sucesos`) y uno de T1-241 (`modulos/red-ferroviaria`). No toca código.

## Criterio de aceptación

- T1-240 (medio): la exigencia de `jefe_up` al firmar la planilla /04 deja de ser un CHECK (las planillas ya firmadas tienen `cargo_ocupado` nulo y, con `NOT VALID`, cualquier UPDATE posterior de esas filas fallaría). Pasa a un CHECK solo de forma (si hay cargo, es `jefe_up` y la planilla está firmada) más un trigger `before insert or update` que exige el cargo en la transición a firmada y que no cambie después, como resolvió T1-91 en `0017-firma-con-cargo-ocupado.sql` (`origin/tarea/T1-91`, `4e4c4ac`). Tests nuevos con REQ-SUC-027 (existe en `plan/requisitos/SUC.md`, línea 241): la base rechaza la firma sin cargo, el cargo que no es `jefe_up` o en una planilla sin firmar, y el cambio del cargo firmado; una planilla firmada con cargo nulo se sigue actualizando. Estado, `depende` y `requiere_humano` sin cambios.
- T1-241 (bajo): el test que discrimina el orden de los `for update` es uno determinista sobre la función que bloquea (sentencias capturadas u orden de los ids pedidos, con ids de distinta cantidad de dígitos); el de dos conexiones queda como complementario, porque puede pasar por timing aunque se pierda el orden. Estado, `depende` y `requiere_humano` sin cambios.
- `plan/decisiones.md`: una fila del 2026-12-09 en «Aceptadas por delegación».
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión de la PR #251, sesión del 2026-12-09; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`009f6d5`): `modulos/sucesos/db/migraciones/0013-danos-y-arrollamientos.sql` (`danos_de_terceros`, `dano_de_terceros_avanza`, líneas 101 a 123), `0012-investigacion-y-medidas.sql` (línea 78), `src/aplicacion/danos.ts` (la firma es un `updateTable`, línea 486) y `plan/requisitos/SUC.md` (REQ-SUC-027, línea 241); contra `origin/tarea/T1-91` (`4e4c4ac`): `modulos/sucesos/db/migraciones/0017-firma-con-cargo-ocupado.sql` y las Notas de T1-91.

## Notas

- Creada el 2026-12-09; `hecha` al integrarse.
- Cambios: `plan/tareas/T1-240-…` (criterio «El cargo queda registrado», tests de la base y Nota del ajuste), `plan/tareas/T1-241-…` (los dos tests del criterio y Nota del ajuste), `plan/decisiones.md` (una fila) y esta tarea.
- Ya cubierto, sin duplicar: ninguna otra tarea toca `danos_de_terceros.cargo_ocupado` ni el orden de bloqueo de la desafectación; no hay tarea nueva.
- Automática: solo edita el plan, sin código, archivos de control ni `docs/fuentes/`. T1-240 sigue siendo humana.
