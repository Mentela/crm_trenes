---
id: T1-281
titulo: Eventos: la instalación de pg-boss es idempotente cuando el dueño es el migrador, y la recuperación de una base de desarrollo queda escrita y probada
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-248]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #287 (T1-248), hallazgo medio sobre el criterio «Instalación idempotente», decidido por delegación de Lorenzo con la recomendación de la sesión de revisión (`plan/decisiones.md`, «Aceptadas por delegación», fila del 2026-12-12 «Instalación de pg-boss cuando el esquema no es del migrador»).

En `origin/tarea/T1-248` (`63a6101`), `plataforma/eventos/db/migraciones/0004-pg-boss.sql` falla si el esquema `pgboss` es de un rol del que `crm_migrador` no es miembro (líneas 39 a 44): es lo que pasa en una base de desarrollo donde el worker lo instaló al arrancar con `migrate: true` y la credencial del administrador (`crm`, superusuario). `crm_migrador` no puede pasarse objetos de un superusuario, así que la migración no puede ser idempotente en ese caso. Se decidió: el criterio de T1-248 vale **cuando el dueño de `pgboss` es `crm_migrador`**, y para la otra base se escribe y se prueba la recuperación (`drop schema pgboss cascade` como administrador y volver a migrar).

## Criterio de aceptación

- **Criterio ajustado.** La instalación es idempotente cuando el dueño de `pgboss` es `crm_migrador` (o un rol del que es miembro): correrla dos veces, o sobre una base donde la librería lo instaló con la credencial del migrador, termina sin error y con el mismo esquema y los mismos grants (los tests de T1-248 en `src/pgBoss.test.ts`, líneas 138 y 148 en la rama, siguen sin cambios). Si es de otro rol, falla y lo dice; no se intenta reasignar.
- **Recuperación escrita.** `SPEC.md` de `plataforma/eventos`, sección «Esquema de pg-boss», suma cómo se recupera una base de desarrollo donde `pgboss` es de otro rol: como administrador, `drop schema pgboss cascade` (se pierden los trabajos de la cola, que en desarrollo no se conservan; en producción el esquema siempre lo instala el migrador) y volver a migrar. El comentario de la 0004 (líneas 23 a 27) no se edita (es una migración aplicada); si hace falta otra redacción del mensaje, va en una migración nueva o en `SPEC.md`.
- **Test del mensaje de error** con REQ-PLA-004 en el título, contra PostgreSQL real: con `pgboss` instalado por el administrador, la migración falla con un mensaje que dice de quién es el esquema, quién migra y la recuperación (`drop schema pgboss cascade` y volver a migrar), y la 0004 no queda aplicada; después de correr esa recuperación como administrador, `base.migrar()` termina sin error y el esquema y los grants son los de una base limpia (la misma foto que compara el test de la línea 148). Amplía el test de la línea 178 de la rama («si el esquema pgboss es de otro rol…») sin aflojarlo: el texto de la línea 188 se sigue exigiendo.
- Ningún test existente se afloja. Nada cambia fuera de `plataforma/eventos`. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #287 (T1-248), sesiones del 2026-12-12 (Notas de T1-248 en la rama, «Revisión de la PR #287» y «Segunda revisión de la PR #287»); regla de delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»).
- REQ-PLA-004; ADR 0011 (roles separados); [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (B + ii: pg-boss lo instala el migrador).
- Verificado contra `origin/tarea/T1-248` (`63a6101`): `plataforma/eventos/db/migraciones/0004-pg-boss.sql` (comentario de la instalación idempotente, líneas 23 a 27; chequeo del dueño y mensaje con `drop schema pgboss cascade`, líneas 39 a 44; chequeo de la versión, líneas 45 a 53), `plataforma/eventos/SPEC.md` (sección «Esquema de pg-boss», líneas 17 a 23) y `src/pgBoss.test.ts` (líneas 138, 148, 178 y 187 a 189).

## Notas

- Creada por T1-280 (2026-12-12).
- **Humana:** depende de T1-248, que es humana y no está integrada (PR #287). Por la instrucción 9 de T0-30 («las tareas `requiere_humano` son hojas: ninguna tarea automática depende de ellas»), una tarea automática no puede depender de ella. Además toca la instalación del esquema de pg-boss y los permisos de la base (ADR 0011 y 0018).
- El criterio «Instalación idempotente» de T1-248 no se reescribe en su archivo desde la PR de plan, para no chocar con la PR #287, que lo cambia: queda ajustado por la fila de `plan/decisiones.md` y por esta tarea. Si la PR #287 se integra con otro arreglo, esta tarea revisa el código integrado y cita las líneas nuevas.
- Los hallazgos bajos de la misma revisión (membresía de `crm_worker` en `crm_app`, `partition` y `table_name` de `pgboss.queue`, el `revoke` a PUBLIC en cada actualización, el candado antes de los chequeos y los grants previos en el camino idempotente) no son de esta tarea: van a la sección e de `plan/handoff-cierre.md`.
- **Hecho (2026-12-14, autónomo).** T1-248 ya está integrada en `desarrollo` (PR #287, `56a085b`); se revisó el código integrado y las líneas citadas coinciden: el chequeo del dueño de `0004-pg-boss.sql` (líneas 39 a 44) ya falla con `El esquema pgboss es de <dueño> y esta migración corre como <migrador>` y nombra `drop schema pgboss cascade` y «volvé a migrar». No hizo falta otra migración: la 0004 no se tocó.
  - `src/pgBoss.test.ts`: test nuevo «REQ-PLA-004: si pgboss lo instaló el administrador, el error dice de quién es, quién migra y cómo recuperarlo, y con esa recuperación la base queda como una limpia», contra PostgreSQL real. Exige el texto del test anterior (que queda igual), `drop schema pgboss cascade` y «volvé a migrar»; que la 0004 no queda aplicada y el esquema sigue siendo del administrador; y que, tras `drop schema pgboss cascade` como administrador y `base.migrar()`, la foto de `pgboss` (objetos, columnas, funciones con ACL, esquema y versión) es la de una base limpia, la misma comparación que el test de idempotencia. Los demás tests no cambian. Pasa sin cambio de código: caracteriza el comportamiento integrado por T1-248.
  - `SPEC.md`, sección «Esquema de pg-boss»: el criterio ajustado (idempotente cuando el dueño es `crm_migrador` o un rol del que es miembro; si no, falla y no reasigna) y la recuperación de una base de desarrollo, con la aclaración de que en producción no aplica.
  - REQ-PLA-004 ya estaba en `Estado: hecho`; no se tocó.
  - Verificación: `pnpm lint`, `typecheck` (con `--workspace-concurrency=1`: el `--parallel` de la raíz lo mataba el OOM de la máquina compartida), `limites`, `trazabilidad` y `pnpm test:cobertura` contra `crm_t1_281`.
