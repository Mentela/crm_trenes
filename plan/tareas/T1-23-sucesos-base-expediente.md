---
id: T1-23
titulo: Sucesos: base del expediente con documentos, firmas, versiones y evidencias
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-20, T1-21]
requisitos: [REQ-SUC-016]
requiere_humano: false
---

## Objetivo

Segunda migración del esquema `sucesos`: expediente, documentos con sus versiones, firmas, evidencias (referencia al objeto de `@crm/archivos` y su huella) y medidas, con las mismas reglas de conservación.

## Criterio de aceptación

- Un documento firmado no se modifica: corregirlo crea una versión nueva y la anterior queda (restricción en la base, con test).
- Cada tabla nueva guarda el id del suceso del que cuelga, para autorizar a través de él (T1-21).
- La base rechaza el DELETE en todas las tablas nuevas y cada registro lleva su fecha de conservación.
- Las evidencias guardan huella SHA-256, autor, hora de carga y hora de captura.
- Deja REQ-SUC-016 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-75.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/schema.sql
- `plataforma/archivos`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-23, modo autónomo): 1) tests de integración en `src/db/expediente.test.ts` con cada criterio nombrando REQ-SUC-016; 2) migración `db/migraciones/0003-expediente.sql`; 3) tipos de Kysely en `src/db/esquema.ts`; 4) SPEC.md y `docs/arquitectura.md`; 5) `pnpm verificar` y revisión.
- Hecho: seis tablas nuevas (`expedientes_del_suceso`, `documentos_del_suceso`, `versiones_de_documento`, `firmas_de_documento`, `medidas_del_suceso`, `evidencias_del_suceso`), todas con `suceso_id`, `rechazar_borrado`/`rechazar_truncate`, `conservar_hasta` que no se acorta y `suceso_inmutable`. Una versión con firmas no se modifica (trigger `version_firmada_inmutable`); corregir es agregar la versión siguiente (consecutiva, con motivo) y la anterior queda con sus firmas. Cada firma va sobre la versión vigente y con su huella; los bloqueos `for share` ordenan una firma contra una edición o una versión nueva concurrentes (test de la carrera). Documentos, firmas y evidencias solo admiten extender `conservar_hasta` (`sucesos.rechazar_cambio()`). Las evidencias guardan clave y versión en `@crm/archivos`, huella SHA-256, autor (identificador, nunca un nombre), hora de captura con su origen y hora de carga. Las hijas de una hija repiten `suceso_id` con clave foránea compuesta.
- REQ-SUC-016 queda en `en-curso` (lo cierra T1-75), con sus tests nombrándolo.
- `src/db/suceso.test.ts`: el test de `conservar_hasta` de T1-21 comparaba contra todas las tablas del esquema y ahora hay seis más; se acotó a sus cinco tablas y la exigencia sobre todo el esquema (columna obligatoria y trigger de borrado en cada tabla) pasó a `expediente.test.ts`, más fuerte que la anterior.
- Para T1-24: los documentos con datos personales reservados no tienen todavía marca `reservado` en la base; la decide T1-24 (columna o tabla aparte). La presentación del expediente (`presentado_en`, `presentado_por`) no tiene aún reglas de una sola vez.
- Fuera de alcance: la demo `C:/Users/loren/Proyectos/demo_trenes/api/src/schema.sql` no está disponible en este entorno; el esquema sale de `dominio/expediente.ts`, del SPEC y de los requisitos SUC-010, 013 y 016.
