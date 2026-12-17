---
id: T1-347
titulo: Sucesos: corregir, firmar y cargar un daño de terceros autoriza antes de bloquear la fila del daño
etapa: 1
modulo: modulos/sucesos
estado: lista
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
