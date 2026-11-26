---
id: T1-82
titulo: Tráfico: esqueleto y SPEC.md, decisión y comunicación del sistema de tráfico en la transición
etapa: 1
modulo: modulos/trafico
estado: lista
depende: []
requisitos: [REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Crear `modulos/trafico` con la decisión por línea sobre el sistema de tráfico y su comunicación a la AC. Es una comunicación ante la autoridad: la aprueba una persona. REQ-TRA-003 es de la etapa 2.

## Criterio de aceptación

- Crea `modulos/trafico` con `package.json` (`@crm/trafico`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- Por línea se registra la decisión (mantener BCyL con licencias o sistema alternativo), su fecha y la constancia de la comunicación a la AC con su huella.
- Un reloj desde la firma del contrato avisa antes del día 120 y antes de la TdP si falta la comunicación (tarea programada en `src/worker.ts`; la registra T1-85).
- La matriz de cumplimiento del técnico 9.2 y 9.3 lista cada inciso con los REQ que lo cubren y su estado, generada desde `plan/requisitos/TRA.md` y los demás archivos de requisitos.
- Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la decisión de la línea y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la decisión de la línea.
- Deja REQ-TRA-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-85.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
