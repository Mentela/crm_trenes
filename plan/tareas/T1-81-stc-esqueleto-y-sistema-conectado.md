---
id: T1-81
titulo: STC: esqueleto y SPEC.md, sistema conectado por línea y su licencia
etapa: 1
modulo: modulos/stc
estado: lista
depende: []
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Crear `modulos/stc` con la configuración del sistema conectado de cada línea y el instrumento que lo respalda. Todo lo del STC lo aprueba una persona.

## Criterio de aceptación

- Crea `modulos/stc` con `package.json` (`@crm/stc`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- Cada línea tiene un sistema conectado (STC de BCyL, alternativo o simulador) con instrumento (licencia o contrato), vigencia y fecha desde la que rige; cada cambio queda auditado.
- Una función pura dice si la configuración permite arrancar en producción (falla con simulador o licencia vencida); el control del arranque lo hace `apps/api` en T1-84.
- La licencia avisa a 90 y 30 días del vencimiento con un reloj de `@crm/plazos` (tarea programada en `src/worker.ts`; la registra T1-85).
- Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el sistema conectado de la línea y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el sistema conectado de la línea.
- Deja REQ-STC-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-85.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Contrato 5.2.1 inc. 7 y 7.7.2; PBCP Belgrano anexo 4; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
