---
id: T1-582
titulo: Worker: prioridad alta: una tarea que falla no deja datos de personas en el log
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-580, T1-592]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Desde [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) la cola guarda solo la clase y el código de una falla, pero el error de la base queda entero en el log del worker, con el mensaje y el `detail`, que pueden citar el nombre de una persona. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Del error quedan la clase, el código, el nombre de la restricción y de la tabla y las líneas de la pila sin su encabezado, con la función de [T1-580](T1-580-nucleo-prioridad-alta-lo-que-queda-de-un-error-en-el-log-sin-datos-de-personas.md). Se suman la cola y el id del trabajo. Nada de `message`, `detail`, `where`, `hint` ni las causas enteras.
- Vale para todo lo que pasa por `paraElLog` y `dejarEnElLog` (`src/fallas.ts`) y para los lugares que escriben el error sin pasar por ahí, como `src/exportacion/restos.ts`. La nota los lista.
- El resumen va en la clave `falla`, la misma que usa la API ([T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md)), y el log del worker pasa por la red compartida de [T1-592](T1-592-nucleo-prioridad-alta-la-red-que-resume-los-errores-del-log-la-comparten-la-api-y-el-worker.md): alcanza también a lo que escriben pg-boss y los módulos.
- pg-boss guarda el error de un trabajo fallido en su tabla (`output`). La nota dice qué queda ahí y si sale en alguna exportación. Si puede citar a una persona, se corrige acá, con test.
- De un error del almacén quedan, como hoy, el código, el estado y el número del pedido.
- Lo que hoy dice que el mensaje quedó en el log (`DONDE_QUEDO_EL_MENSAJE`) dice lo que queda de verdad.
- Lo que escribe el despachador de eventos por su cuenta es de `plataforma/eventos`: si también deja el mensaje de la base, la nota lo dice y propone su tarea. Acá no se toca.
- Tests con un error real de PostgreSQL que cite un nombre, en una tarea programada y en un suscriptor: no aparece ni en el log ni en la cola, y con lo que queda se encuentra la falla.
- Los asserts existentes no se aflojan: si uno exige el mensaje en el log, la nota dice qué exigía y por qué cambia. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #591, 2026-12-29, por delegación.
