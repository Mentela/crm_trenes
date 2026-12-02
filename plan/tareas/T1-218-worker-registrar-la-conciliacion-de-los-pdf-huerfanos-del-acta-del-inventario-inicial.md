---
id: T1-218
titulo: Worker: registrar la conciliación de los PDF huérfanos del acta del inventario inicial de bienes
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-207, T1-217]
requisitos: []
requiere_humano: true
---

## Objetivo

Montar en el worker la tarea programada que exporta `@crm/bienes/worker` para conciliar los PDF huérfanos del acta del inventario inicial (T1-217). Seguimiento bajo de la revisión de la PR #223 (T1-167), sesión del 2026-12-02. El almacén del worker lo suma T1-207 (`Puertos` con `almacen`, `@crm/archivos` en `package.json`).

## Criterio de aceptación

- En la entrada de bienes de `src/registro.ts`, la lista de tareas suma la de T1-217 con el almacén del punto de composición (por ejemplo `crearTareaDeConciliarPdfsDelActa({ almacen })`, el nombre que defina T1-217), junto a las que ya monten T1-207 y T1-208.
- Tests en `apps/worker`: la tarea queda registrada y recibe el almacén del punto de composición (un almacén de prueba, sin MinIO).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #223 (T1-167), sesión del 2026-12-02.
- ADR 0009 §2 (puertos inyectados desde el punto de composición); ADR 0002.
- Verificado contra `origin/desarrollo`: `apps/worker/src/registro.ts` (`Puertos`, entrada de bienes), `plan/tareas/T1-207-worker-registrar-la-conciliacion-de-fotos-de-bienes.md` y `T1-208-worker-prioridad-alta-montar-el-reloj-del-informe-conjunto-de-bienes.md`.

## Notas

- Creada por T1-209 (2026-12-02). Humana porque depende de T1-217 y T1-207, que son humanas (T0-30 inst. 9 y ADR 0012).
