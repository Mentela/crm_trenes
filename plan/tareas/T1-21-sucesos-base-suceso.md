---
id: T1-21
titulo: Sucesos: base del suceso con DELETE rechazado y fecha de conservación
etapa: 1
modulo: modulos/sucesos
estado: lista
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
