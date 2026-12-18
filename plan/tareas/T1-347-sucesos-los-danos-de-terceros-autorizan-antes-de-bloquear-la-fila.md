---
id: T1-347
titulo: Sucesos: corregir, firmar y cargar un daño de terceros autoriza antes de bloquear la fila del daño
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-SUC-010, REQ-SUC-027]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión de la PR #357 (T1-328), 2026-12-16, hallazgo preexistente de seguridad. `danoParaEscribir` (`modulos/sucesos/src/aplicacion/danos.ts:290-301`) toma la fila de `sucesos.danos_de_terceros` con `FOR UPDATE` y recién después llama a `sucesoAutorizado`. Así, un usuario de otra empresa (o de un ramal fuera de su alcance) que conoce el id de un daño:

- bloquea la fila de un daño ajeno mientras dura su transacción, y
- si otra transacción la tiene tomada, queda esperando antes de recibir el 404: por la demora puede inferir que el daño existe y que alguien lo está editando.

Es la misma regla que T1-89 aplicó al expediente y [T1-223](T1-223-sucesos-editar-el-suceso-autoriza-antes-de-bloquear.md) a editar el suceso: autorizar sin bloquear, bloquear y volver a autorizar. La usan los cuatro llamados de `danos.ts` (`:447`, `:508`, `:553` y `:623`).

## Criterio de aceptación

- `danoParaEscribir` lee el daño sin bloqueo y autoriza su suceso (`sucesoAutorizado` sin bloqueo; 404 con el id del daño si no existe o no está en el alcance, como hoy). Después toma el daño con `FOR UPDATE`, comprueba que siga existiendo y con el mismo `suceso_id`, y vuelve a autorizar con el bloqueo del suceso que pidió quien llama. Conserva el orden de bloqueo de hoy (daño y después suceso) para no abrir interbloqueos con los demás caminos que lo toman. El resto (versión, firmado, reconstrucción, auditoría y eventos) no cambia.
- **Test `REQ-SUC-010` nuevo** contra PostgreSQL real con dos conexiones, como los de «alcance antes que los bloqueos» de `src/http/expedienteConcurrencia.test.ts:250` (T1-89 y T1-223): una transacción toma el daño con `FOR UPDATE` y no confirma; un usuario de otra empresa pide escribirlo (una de las rutas de daños de `src/http/danos.ts`) y recibe 404 sin quedar esperando (tiempo acotado o `pg_blocking_pids`); un usuario con alcance queda en la cola y escribe al soltarse.
- `modulos/sucesos/SPEC.md`: si la frase de T1-89 sobre «alcance antes que los bloqueos» enumera las escrituras, suma las de daños.
- Sin cambiar asserts de tests existentes (si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué). `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #357 (T1-328), 2026-12-16, hallazgo bajo preexistente, llevado a tarea por ser de seguridad (corte de alcance del handoff).
- Ley 25.326 art. 9 (seguridad de los datos), como en T1-223.
- Código leído en `origin/desarrollo` (`b7194b5`): `modulos/sucesos/src/aplicacion/danos.ts`, `delSuceso.ts:66-95` (`sucesoAutorizado`), `src/http/expedienteConcurrencia.test.ts`.

## Notas

- Creada el 2026-12-17 por [T1-345](T1-345-plan-seguimientos-de-las-pr-356-a-361.md).
- **Automática:** un archivo de aplicación del módulo, un test nuevo y, si hace falta, una frase de la SPEC del módulo; no cambia asserts ni toca otro módulo.
- **Plan (2026-12-17):** 1) test `REQ-SUC-010` nuevo en `src/http/danos.test.ts` (rojo: el ajeno quedaba «esperando» detrás del `FOR UPDATE` del daño); 2) `danoParaEscribir` lee sin bloqueo, autoriza, toma el daño con `FOR UPDATE`, comprueba que siga con el mismo suceso y vuelve a autorizar con el bloqueo pedido; 3) frase de la SPEC; 4) `pnpm verificar`.
- **Hecho:** `modulos/sucesos/src/aplicacion/danos.ts` (`danoParaEscribir`): autoriza el suceso sin bloquear antes de tomar el daño; si entre la lectura libre y el bloqueo el daño desapareció o cambió de suceso, 404 con el id del daño; con el daño bloqueado vuelve a autorizar con el bloqueo del suceso de quien llama. El orden de bloqueo sigue siendo daño y después suceso. Los cuatro llamados (bien, costo, firma de la planilla y reconstrucción) no cambian.
- **Test:** `src/http/danos.test.ts`, «alcance antes que el bloqueo del daño»: con el daño tomado `FOR UPDATE` desde otra conexión, un concesionario de otra empresa y un subcontratista de la misma empresa en otro ramal reciben 404 (con el id del daño) en las cuatro rutas de escritura antes de 2 s y sin quedar en la cola (`pg_blocking_pids`); el usuario con alcance queda en la cola y escribe (201) al soltarse. Ningún assert existente cambió.
- **SPEC:** la frase de T1-89/T1-223 sobre autorizar antes de bloquear suma las escrituras de daños.
- **Revisión:** sin herramienta de subagentes en esta sesión; se hizo con los criterios de `revisor-codigo` y `revisor-seguridad` sobre el diff, sin hallazgos críticos ni altos.
- **Verificación:** `pnpm verificar` en verde (lint, tipos, límites, trazabilidad; 470 archivos, 5157 tests). Una corrida anterior falló en módulos ajenos porque el contenedor de PostgreSQL compartido se reinició a mitad de camino; se repitió completa. REQ-SUC-010 y REQ-SUC-027 ya estaban en `Estado: hecho`.
- **Correcciones de la revisión (PR #369):**
  1. Faltaba cubrir la segunda autorización con el daño bloqueado. Test nuevo `REQ-SUC-010` en `src/http/danos.test.ts`: un subcontratista con alcance solo en C3 queda en la cola del daño bloqueado y, mientras espera, el concesionario pasa el suceso a C14. Al soltarse el daño, las cuatro escrituras responden 404 y no escriben nada. Lo comprobé con una mutación que usa la autorización libre en lugar de la segunda: el test nuevo falla.
  2. Las escrituras de costo, firma de la planilla y reconstrucción volvían a autorizar leyendo el suceso sin bloquearlo. `danoParaEscribir` ahora bloquea el suceso con `compartir` (FOR KEY SHARE) por omisión. El orden sigue siendo daño y después suceso, y es el mismo que ya tenía cargar un bien. Una edición en curso del suceso termina antes, y la escritura se autoriza con el ramal nuevo. Test nuevo `REQ-SUC-010`: otra conexión toma el suceso FOR UPDATE y le cambia el ramal sin confirmar. Las cuatro escrituras esperan y, al confirmarse la edición, responden 404 sin escribir. Antes del arreglo estaba en rojo: el costo se escribía (201). La SPEC aclara qué bloqueo toman.
