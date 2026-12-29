---
id: T1-581
titulo: API: prioridad alta: un error no controlado no deja datos de personas en el log
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-580]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Cuando algo falla y la respuesta es un 500, `apps/api/src/app.ts` escribe el error entero en el log («error no controlado»). Si viene de la base, el mensaje o el `detail` pueden citar el nombre de una persona. Pasa en todos los módulos. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Del error quedan la clase, el código, el nombre de la restricción y de la tabla y las líneas de la pila sin su encabezado, con la función de [T1-580](T1-580-nucleo-prioridad-alta-lo-que-queda-de-un-error-en-el-log-sin-datos-de-personas.md). Se suman la plantilla de la ruta y el `traceId`. Nada de `message`, `detail`, `where`, `hint` ni las causas enteras.
- Vale para cualquier error que no sea de dominio, no solo los de la base.
- La nota lista los demás lugares de `apps/api` que escriben un error en el log (el pool, el arranque, el apagado, la salud, los ganchos) y qué se hizo con cada uno.
- Tests por ruta con errores reales de PostgreSQL que citen un nombre: no aparece ni en el log ni en la respuesta, y con lo que queda se encuentra la falla.
- La respuesta no cambia: el mismo 500, con el mismo cuerpo.
- Los asserts existentes no se aflojan: si uno exige el mensaje en el log, la nota dice qué exigía y por qué cambia. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #591, 2026-12-29, por delegación.
- Lo que un módulo escribe por su cuenta en el log queda en la tarea de cada módulo.
