---
id: T1-335
titulo: Archivos: los MinIO de prueba que deja una corrida cortada se limpian al arrancar la siguiente
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

`levantarMinioDePrueba` (`plataforma/archivos/src/pruebas.ts`) levanta un contenedor de MinIO por archivo de test con `docker run --detach --rm --label crm.pruebas=archivos` (`:100-119`) y lo borra con `detener` (`:128-130`). Si la corrida se corta (un `kill`, un timeout del agente, Ctrl+C), `detener` no corre y `--rm` no alcanza: el contenedor sigue vivo, porque MinIO no termina solo. En el servidor de desarrollo compartido llegaron a quedar 69 contenedores con carga 49, que además hacen fallar por tiempo otros tests (ver la sección e de `plan/handoff-cierre.md`, filas del 2026-12-15).

La etiqueta ya existe pero no dice de qué corrida es ni cuándo arrancó, y nada limpia los viejos.

## Criterio de aceptación

- **Etiqueta con dueño y hora.** Cada contenedor suma etiquetas con la hora de inicio y el proceso que lo levantó (por ejemplo `crm.pruebas.inicio=<ISO>` y `crm.pruebas.pid=<pid>@<host>`), además de `crm.pruebas=archivos`.
- **Limpieza al arrancar.** Antes de levantar uno nuevo, una vez por proceso, borra (`docker rm --force --volumes`) los contenedores con `crm.pruebas=archivos` que cumplan las dos condiciones: más viejos que una antigüedad con su motivo (por ejemplo 2 h, muy por encima de una corrida completa) **y** cuyo proceso dueño ya no existe en este host (o que no tienen las etiquetas nuevas, es decir, de antes de esta tarea). Nunca borra uno de otra corrida en curso: el servidor y Docker son compartidos entre agentes. Un error de Docker al limpiar se loguea y no corta la corrida.
- Con `ARCHIVOS_S3_ENDPOINT` (sin Docker) no hace nada.
- **Tests** en `plataforma/archivos` con un `docker` falso (la opción `docker` de `levantarMinioDePrueba`, `:42`): borra solo los viejos de procesos muertos, no toca uno reciente ni uno de un proceso vivo, sigue si `docker ps` falla, y limpia una sola vez por proceso.
- `SPEC.md` de `plataforma/archivos` (o el comentario de `pruebas.ts`) dice cómo se limpian y cómo borrar a mano los que queden (`docker rm -f $(docker ps -aq --filter label=crm.pruebas=archivos)`).
- `pnpm verificar` en verde.

## Fuentes

- Observación del servidor de desarrollo compartido, 2026-12-15 (69 contenedores de MinIO de prueba vivos, carga 49).
- Código leído en `origin/desarrollo` (`60d08e7`): `plataforma/archivos/src/pruebas.ts`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Humana:** `plataforma/archivos` es zona marcada (`docs/automatizacion.md`, «Evaluar»), aunque el cambio es solo del entorno de pruebas. Ninguna automática depende de ella.
- Las bases de prueba huérfanas van aparte, en [T1-336](T1-336-db-las-bases-de-prueba-de-corridas-cortadas-se-limpian-al-arrancar.md) (`plataforma/db`), por la regla de un módulo por tarea.
