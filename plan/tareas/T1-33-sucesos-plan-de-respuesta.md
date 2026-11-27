---
id: T1-33
titulo: Sucesos: plan de respuesta vigente, revisión anual, simulacros y capacitación
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-21]
requisitos: [REQ-SUC-019, REQ-SUC-020, REQ-SUC-021, REQ-SUC-022]
requiere_humano: false
---

## Objetivo

Registrar qué versión del PRE rige, sus revisiones, los simulacros y las capacitaciones anuales, con sus alertas, migrando la gestión de la demo.

## Criterio de aceptación

- Se sabe qué versión del PRE rige y desde cuándo, con las constancias de comunicación a la CNRT y de coordinación con cada operador; sin versión propia comunicada, la vigente es la del anexo 1.
- Cada revisión es una versión con fecha, motivo y responsable; un reloj vence a los 12 meses de la última y avisa antes; un cambio significativo abre una revisión pendiente.
- Cada simulacro registra fecha, escenario, participantes, resultados y acciones con evidencia; 12 meses sin simulacro generan una alerta.
- Cada capacitación registra fecha, contenido, instructor, asistentes y constancia; al cierre del año sale la lista del personal sin ella y el registro de un año se exporta.
- Rutas con `config.permiso`; las alertas son tareas programadas en `src/worker.ts`.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión del PRE, el simulacro o la capacitación y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión del PRE, el simulacro o la capacitación.
- Pasa REQ-SUC-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-022 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/gestion.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/gestion.ts
- Contrato 7.6.2; técnico 8.1

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Plan (T1-33, agente autónomo): 1) dominio puro `src/dominio/planDeRespuesta.ts` con sus tests (versión, comunicación, coordinación, plan vigente con respaldo en el anexo 1, reloj anual con `@crm/plazos`, cambio significativo, simulacro, personal, capacitación, faltantes y CSV); 2) migración `0004-plan-de-respuesta.sql` con `empresa_id`, `linea` (y `ramal`/`km` en el simulacro) e índices, inalterabilidad y conservación; 3) casos de uso en `src/aplicacion/` (versiones, cambios, situación, simulacros, padrón, capacitaciones, faltantes, exportación auditada, alertas) con auditoría y outbox; 4) rutas con `config.permiso` y OpenAPI en `src/http/`; 5) tarea programada `sucesos.relojes-del-plan-de-respuesta` en `crearTareasDeSucesos` (`src/worker.ts`); 6) eventos en `contratos.ts` y `SPEC.md`.
- Hecho: todo lo anterior. Tests de integración contra PostgreSQL real con `fastify.inject` (`src/http/planDeRespuesta.test.ts`, `src/http/capacitaciones.test.ts`): otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar versión, simulacro, capacitación y padrón; mover un simulacro a un ramal (o una capacitación a una línea) fuera del alcance da 404; la empresa del cuerpo se descarta y la base rechaza cambiarla; la CNRT lee y no escribe.
- Decisiones dentro del alcance (sin ADR, siguen patrones existentes): el PRE, el padrón y las capacitaciones son registros de toda la línea (sin ramal, como las versiones de la línea de base de T1-47); el simulacro lleva ramal y km. Una versión rige si se comunicó a la CNRT y empezó su vigencia; sin ninguna rige el anexo 1. Sin revisión ni simulacro propios, los 12 meses corren desde la toma de posesión («Interpretación: validar con el asesor»). Un cambio significativo queda pendiente hasta que una versión lo nombra en `cambiosAtendidos`. Un simulacro exige al menos un operador u organismo público y una acción cumplida exige evidencia (referencia y, opcional, huella SHA-256). Como no hay todavía módulo de personal, el padrón del personal operativo y jerárquico vive en `sucesos.personal_del_pre` (marcada `reservado`); los eventos y las alertas llevan cantidades, nunca legajos, y la exportación anual con nombres queda auditada.
- Test existente ajustado con motivo: `src/db/suceso.test.ts` («las tablas generales no tienen columnas de datos personales») excluía solo `personas_del_suceso`; ahora también excluye el padrón `personal_del_pre`, y se agregó un test que exige que toda tabla excluida esté marcada `reservado`. La columna con la referencia del documento del PRE se llama `referencia_documento` para no confundirse con un documento de identidad. `src/http/plugin.test.ts` documentaba un montaje sin rutas «todavía»: ahora lista las rutas con su permiso.
- Pendiente fuera del módulo (otras tareas): montar `crearPluginDeSucesos({ db, concesion })` en `apps/api` y `crearTareasDeSucesos({ concesion })` en `apps/worker` (hoy ningún módulo está montado en `apps/api/src/registro.ts`); otorgar a `crm_app` lo que necesitan `auditoria` y `eventos` (por eso los tests de rutas usan la credencial dueña, como los demás módulos). La demo (`C:/Users/loren/Proyectos/demo_trenes`) no está accesible desde este entorno: la migración de su gestión se hizo desde los requisitos. Las pantallas son T1-40.
- Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad y 1502 tests). Sin pantallas, sin e2e.
