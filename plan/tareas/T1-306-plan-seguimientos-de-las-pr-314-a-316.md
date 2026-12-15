---
id: T1-306
titulo: Plan: seguimientos de la revisión de las PR #314 a #316 (candados de la constatación, proveedor de anclajes y almacén de anclas)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejó la sesión de revisión del 2026-12-15 sobre las PR #314 (T1-252, `17cac1c`), #315 (T1-288, `672c954`) y #316 (T1-297, `264268c`), todavía abiertas, con sus revisiones independientes, y la decisión por delegación sobre el 409 `reclamo-ocupado`. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, agrupadas por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md) (`modulos/bienes`, humana, depende de T1-252): `editarReclamo` autoriza con la empresa del usuario antes de tomar la fila y con `lock_timeout` (medio de seguridad: la espera era un oráculo de existencia para otra empresa; ítem i); `confirmarConstatacion` con tope (k); el `SPEC.md` documenta el 409 `reclamo-ocupado` aceptado y la espera de la cabeza de auditoría sale con otro código (j); el intento rechazado lleva la huella que devolvió el almacén (l; cambia un assert de la #314, explicado); no se audita un intento «rechazado» de lo que se confirmó (a); los tests de concurrencia sincronizan con una barrera sobre `pg_stat_activity`/`pg_locks` (b).
  - [T1-308](T1-308-auditoria-el-proveedor-de-anclajes-no-queda-envenenado-la-ruta-para-terceros-no-se-saltea-el-control-y-el-esquema-es-estricto.md) (`plataforma/auditoria`, humana, depende de T1-288): `proveedorDeAnclajes` no queda envenenado si `leer()` lanza síncrono (d, sube a medio); el proveedor es obligatorio en lo que exporta `@crm/auditoria`, con guarda en tiempo de ejecución y sin opción pública para saltear `anclajesAlDia` (e, parte de código); `validarContenido` rechaza `-0`, `7.0`, `7e0` y claves repetidas (f).
  - [T1-309](T1-309-archivos-cota-de-paginas-de-las-anclas-nosuchbucket-al-publicar-y-senal-por-llamada-en-subir.md) (`plataforma/archivos`, humana, depende de T1-297): cota de páginas en `listar` (g); test de `publicar` con un cliente falso que rechaza `NoSuchBucket` 404 y otro con `AccessDenied` 403 (h); y `Almacen.subir` con una señal por llamada que corta el pedido y los reintentos del cliente (c, `maxAttempts` dentro del candado). La tarea explica por qué va en `plataforma/archivos` como señal y no como una opción para desactivar reintentos: bienes no puede cortar nada sin que el puerto la acepte, `maxAttempts` es del cliente en el SDK v3 y un solo intento igual quedaría colgado hasta el `requestTimeout` de 30 s.
  - [T1-310](T1-310-api-limite-de-frecuencia-por-usuario-de-las-rutas-que-suben-el-pdf-de-la-constatacion.md) (`apps/api`, humana, depende de T1-252): límite de frecuencia por usuario de las dos rutas que suben el PDF de la constatación, con 429 y `Retry-After` (c, rate limit).
  - [T1-311](T1-311-bienes-la-subida-del-pdf-de-la-constatacion-se-corta-con-su-plazo-sin-reintentos-del-cliente-s3.md) (`modulos/bienes`, humana, depende de T1-252, T1-307 y T1-309): `subirPdf` pasa la señal del plazo a `almacen.subir` (c, la parte de bienes).
- Tarea existente ajustada:
  - [T1-257](T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md): criterio nuevo «La composición pasa el proveedor perezoso, y un test lo exige» (tests armados con la composición real que fallan con una lista fija o sin anclajes, y un test de la composición), nota del ajuste y dependencia de T1-308 (e).
- `plan/decisiones.md`, «Aceptadas por delegación», y `plan/handoff-cierre.md`, sección a: una fila cada uno del 409 `reclamo-ocupado` por la espera del candado (5 s) menor que el plazo de la subida (15 s), con fecha 2026-12-15 (j).
- `plan/handoff-cierre.md`, sección e: nada; todos los ítems van a tarea.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-15 sobre las PR #314 (T1-252, `17cac1c`), #315 (T1-288, `672c954`) y #316 (T1-297, `264268c`), con su sección «Revisión de la sesión de revisión» (d sube a medio y va a tarea; h se concreta con un cliente falso; i, j, k y l de la #314; e con criterio en T1-257; f con `validarContenido`); revisión independiente de las tres PR (ítems a a h).
- Código leído en las ramas abiertas: `origin/tarea/T1-252` (`modulos/bienes/src/aplicacion/constatacionDelReclamo.ts`, `evidencias.ts`, `reclamos.ts`, `src/http/constatacionDelReclamo.test.ts`), `origin/tarea/T1-288` (`plataforma/auditoria/src/anclajes.ts`, `terceros.ts`, `index.ts`, `terceros.test.ts`, `anclajes.test.ts`) y `origin/tarea/T1-297` (`plataforma/archivos/src/anclas.ts` y `anclas.test.ts`); `origin/desarrollo` (`05e0220`): `plataforma/archivos/src/almacen.ts` y `apps/api/src/registro.ts`.

## Notas

- **Humana:** crea tareas de zonas marcadas (`plataforma/auditoria`, `plataforma/archivos`), registra una decisión por delegación y la PR lleva `requiere-humano`.
- Todas las tareas nuevas son humanas: las de bienes tocan la seguridad entre empresas o lo que se audita y entra en COMPLIANCE de un acta con efecto legal (contrato 9.6.7, ADR 0017); las de plataforma son zonas marcadas; la de `apps/api` depende de T1-252, humana (ninguna automática depende de una humana, ADR 0012 §1).
- Las tareas que corrigen código de las PR abiertas dependen de su tarea (T1-307 y T1-311 de T1-252, T1-308 de T1-288, T1-309 de T1-297): si alguna PR se integra con otras líneas, las citas por símbolo y por título de test siguen valiendo.
- Ids: T1-306 a T1-311. El siguiente libre es T1-312.
