---
id: T1-335
titulo: Archivos: los MinIO de prueba que deja una corrida cortada se limpian al arrancar la siguiente
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

`levantarMinioDePrueba` (`plataforma/archivos/src/pruebas.ts`) levanta un contenedor de MinIO por archivo de test con `docker run --detach --rm --label crm.pruebas=archivos` (`:100-119`) y lo borra con `detener` (`:128-130`). Si la corrida se corta (un `kill`, un timeout del agente, Ctrl+C), `detener` no corre y `--rm` no alcanza: el contenedor sigue vivo, porque MinIO no termina solo. En el servidor de desarrollo compartido llegaron a quedar 69 contenedores con carga 49, que además hacen fallar por tiempo otros tests (ver la sección e de `plan/handoff-cierre.md`, filas del 2026-12-15).

La etiqueta ya existe pero no dice de qué corrida es ni cuándo arrancó, y nada limpia los viejos.

## Criterio de aceptación

- **Etiqueta con dueño y hora.** Cada contenedor suma etiquetas con la hora de inicio y el proceso que lo levantó (por ejemplo `crm.pruebas.inicio=<ISO>` y `crm.pruebas.pid=<pid>@<host>`), además de `crm.pruebas=archivos`.
- **Limpieza al arrancar.** Antes de levantar uno nuevo, una vez por proceso, borra (`docker rm --force --volumes`) los contenedores con `crm.pruebas=archivos` que cumplan las dos condiciones: más viejos que una antigüedad con su motivo (por ejemplo 2 h, muy por encima de una corrida completa) **y** cuyo proceso dueño ya no existe en este host Solo limpia los propios: con las etiquetas nuevas y cuyo dueño es **este host**. Uno sin las etiquetas nuevas (de ramas de antes de esta tarea, que pueden estar corriendo en el mismo Docker) o de otro host **no se toca**, igual que las bases sin marca en T1-336: no hay forma de saber si es de una corrida viva. Esos quedan para la limpieza manual documentada. Nunca borra uno de otra corrida en curso: el servidor y Docker son compartidos entre agentes. Un error de Docker al limpiar se loguea y no corta la corrida.
- Con `ARCHIVOS_S3_ENDPOINT` (sin Docker) no hace nada.
- **Tests** en `plataforma/archivos` con un `docker` falso (la opción `docker` de `levantarMinioDePrueba`, `:42`): borra solo los viejos de procesos muertos, no toca uno reciente, uno de un proceso vivo, uno de otro host ni uno sin las etiquetas nuevas, sigue si `docker ps` falla, y limpia una sola vez por proceso.
- `SPEC.md` de `plataforma/archivos` (o el comentario de `pruebas.ts`) dice cómo se limpian y cómo borrar a mano los que queden (`docker rm -f $(docker ps -aq --filter label=crm.pruebas=archivos)`).
- `pnpm verificar` en verde.

## Fuentes

- Observación del servidor de desarrollo compartido, 2026-12-15 (69 contenedores de MinIO de prueba vivos, carga 49).
- Código leído en `origin/desarrollo` (`60d08e7`): `plataforma/archivos/src/pruebas.ts`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Humana:** `plataforma/archivos` es zona marcada (`docs/automatizacion.md`, «Evaluar»), aunque el cambio es solo del entorno de pruebas. Ninguna automática depende de ella.
- Ajuste de la revisión de la PR #345 (por delegación): solo se limpian los contenedores propios del host y con etiqueta; los de otro host o sin etiquetas nuevas no se tocan.
- Las bases de prueba huérfanas van aparte, en [T1-336](T1-336-db-las-bases-de-prueba-de-corridas-cortadas-se-limpian-al-arrancar.md) (`plataforma/db`), por la regla de un módulo por tarea.
- **Hecha el 2026-12-18** (agente, modo autónomo). Plan: tests primero en `limpieza.test.ts` con un `docker` falso, después `limpieza.ts` y el cableado en `pruebas.ts`, siguiendo el patrón de T1-336 (`plataforma/db/src/limpieza.ts`).
  - La función se llama `levantarS3DePrueba` (no `levantarMinioDePrueba`, como dice el objetivo).
  - `plataforma/archivos/src/limpieza.ts`: `etiquetasDeCorrida()` suma `crm.pruebas.inicio=<ISO>` y `crm.pruebas.pid=<pid>@<host>` a `crm.pruebas=archivos`; `listarMiniosDePrueba(docker)` lee `docker ps --all --no-trunc --filter label=crm.pruebas=archivos` con las dos etiquetas; `limpiarMiniosHuerfanos(docker)` borra con `docker rm --force --volumes` solo los que tienen las dos etiquetas, dueño de este host (`os.hostname()`), inicio de hace más de `ANTIGUEDAD_PARA_LIMPIAR` (2 h, con su motivo) y pid que ya no existe (`process.kill(pid, 0)`; `EPERM` cuenta como vivo). Un error de `docker ps` o de un borrado se avisa y sigue. `limpiarUnaVezPorProceso(docker)` corre la limpieza una vez por ejecutable de Docker y nunca falla.
  - `pruebas.ts`: `levantarS3DePrueba` llama a `limpiarUnaVezPorProceso(docker)` después del atajo de `ARCHIVOS_S3_ENDPOINT` (que no toca Docker) y antes de `docker run`, que ahora lleva las tres etiquetas. El comentario de cabecera dice cómo se limpian y cómo borrar a mano los que queden. No se tocó `SPEC.md` (lo toca la PR abierta de T1-325); el criterio admite el comentario de `pruebas.ts`.
  - Tests (`limpieza.test.ts`): con el `docker` falso (un ejecutable de Node en un directorio temporal que anota sus argumentos y responde `ps`, `rm` y `run`) se comprueba que solo se borra el viejo de un proceso muerto de este host (no uno reciente, de un proceso vivo, de otro host, sin etiquetas nuevas o con etiquetas ilegibles), que un `docker ps` que falla o un `rm` que falla se avisan y no cortan, que `levantarS3DePrueba` limpia una sola vez por proceso y antes de `run`, las etiquetas del `run`, y que con `ARCHIVOS_S3_ENDPOINT` no se llama a Docker. Un test con el Docker real solo lee: las etiquetas del contenedor levantado salen bien con el formato de `docker ps`.
  - Sin requisito en el título de los tests: la tarea no tiene `requisitos` y no se cambió ningún `Estado:`.
  - Riesgos aceptados: un pid reusado después de 2 h hace que un huérfano no se borre (conservador); dos máquinas con el mismo hostname y distinto espacio de pids que compartan el Docker podrían borrarse entre sí uno de más de 2 h. El falso es un script con shebang: los tests de la limpieza corren en Linux y macOS, no en Windows.
  - Revisión: no hubo herramienta de subagentes en la sesión; la revisión con el rol `revisor-codigo` la hizo el mismo agente sobre el diff.
  - Verificación: `pnpm verificar` en verde (473 archivos, 5200 tests), con `DATABASE_URL` de una base propia.
