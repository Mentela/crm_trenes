---
id: T1-21
titulo: Sucesos: base del suceso con DELETE rechazado y fecha de conservación
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-18]
requisitos: [REQ-SUC-016]
requiere_humano: false
---

## Objetivo

Escribir la migración del esquema `sucesos` para el suceso, sus relojes, avisos y comunicaciones, a partir de `schema.sql` de la demo pero sobre `@crm/db` (PostgreSQL, Kysely) en lugar de SQLite.

## Criterio de aceptación

- Tablas de suceso (con ramal y km, nunca solo texto de ubicación), relojes, avisos y comunicaciones, con los tipos de Kysely del módulo.
- La base rechaza el DELETE en todas ellas (test que lo intenta) y cada registro lleva su fecha de conservación: fin de la concesión más 10 años, configurable.
- Los datos personales reservados van en columnas o tabla aparte para que ninguna consulta general los traiga por descuido.
- El suceso lleva `empresa_id`, `linea` y `ramal` (con índice por empresa, línea y ramal) para autorizar por recurso; las tablas que cuelgan de él guardan el id del suceso y se autorizan a través de él (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- Deja REQ-SUC-016 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-75.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/schema.sql
- [ADR 0002](../../docs/adr/0002-postgresql-esquema-por-modulo.md)
- Técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-21): 1) dominio `conservacion.ts` con test (fin de la concesión + 10 años, configurable hacia arriba, nunca menos); 2) test de integración `src/db/suceso.test.ts` contra la base real como `crm_app`; 3) migración `0002-suceso.sql`; 4) tipos de Kysely en `src/db/esquema.ts`; 5) SPEC.md, línea en `docs/arquitectura.md` y REQ-SUC-016 en `en-curso`.
- Hecho: tablas `sucesos.sucesos` (empresa, línea, ramal y km con índice `(empresa_id, linea, ramal)`, número único por empresa, víctimas como cantidades, once datos del aviso salvo los personales), `personas_del_suceso` (datos reservados, comentario `reservado` para que la exportación de T1-56 la excluya), `relojes_del_suceso`, `avisos_del_suceso` y `comunicaciones_del_suceso`. Todas con `rechazar_borrado` (DELETE y TRUNCATE), `conservar_hasta not null` y un trigger que impide acortarla; la empresa del suceso y el `suceso_id` de las hijas no cambian; una comunicación no cambia lo comunicado. `crm_app` recibe select, insert y update, nunca delete.
- La demo (`schema.sql` en `C:/Users/loren/…`) no está disponible en el entorno de la nube: las columnas salen del dominio ya migrado (`catalogos.ts`, `avisoInicial.ts`, `relojes.ts`, `derivacion.ts`) y del SPEC.md. Si la demo tiene columnas que faltan, las suma la tarea que las usa con una migración nueva (T1-22: marca de ubicación fuera de la concesión y marcas de incendio, derrame y daño ambiental).
- `crm_app` puede leer `personas_del_suceso`; que solo la lea el caso de uso auditado con el rol de datos reservados es de T1-86.
- REQ-SUC-016 queda `en-curso` (lo pasa a `hecho` T1-75).
- Verificación: `DATABASE_URL=…/crm_t1_21 pnpm verificar` en verde (122 archivos, 1162 tests; límites y trazabilidad ok).
