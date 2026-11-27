---
id: T1-82
titulo: Tráfico: esqueleto y SPEC.md, decisión y comunicación del sistema de tráfico en la transición
etapa: 1
modulo: modulos/trafico
estado: hecha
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
- Plan (T1-82, modo autónomo): 1) paquete `@crm/trafico` con dominio puro y tests (catálogos, decisión y comunicación, constancia, reloj del día 120 y de la TdP sobre `@crm/plazos`, matriz del técnico 9.2 y 9.3); 2) migraciones `0001-inalterabilidad.sql` y `0002-decision-del-sistema.sql` con su test contra la base; 3) casos de uso con auditoría y outbox, rutas con `config.permiso`, tarea del worker y `SPEC.md`; 4) tests de integración con PostgreSQL y MinIO reales; 5) `pnpm verificar`, revisión y PR.
- Hecho: `modulos/trafico` con `GET`/`POST /trafico/decisiones-de-sistema`, `GET`/`PATCH /trafico/decisiones-de-sistema/:id` y `POST /trafico/decisiones-de-sistema/:id/comunicaciones` (constancia PDF/JPEG/PNG en el almacén con huella y bloqueo, REQ-PLA-008); `crearPluginDeTrafico` en `src/http/index.ts`; `suscriptores` (vacía) y `tareas` con `trafico.avisos-de-comunicacion` en `src/worker.ts` (la registra T1-85); matriz en `src/dominio/matriz.ts`, impresa con `pnpm --filter @crm/trafico matriz` (no se guarda copia: los estados cambian con cada tarea). REQ-TRA-002 queda `en-curso`.
- Decisiones de esta tarea, dentro del alcance: la decisión es de la línea entera, así que el recurso no tiene ramal (`exigir` con `{ tipo, id, empresa, linea }`; un usuario restringido a ramales no la ve, igual que en `filtroDeAlcance`) y el test de «mover fuera del alcance» mueve la decisión a una línea fuera del alcance. Las fechas de la transición (firma del contrato y TdP) se cargan por línea con la decisión: así el reloj del worker solo necesita la base. Una comunicación queda vigente mientras la decisión y el sistema comunicados sean los actuales. Las tablas no llevan `conservar_hasta`: REQ-TRA-002 no lo pide; la base rechaza el DELETE y el TRUNCATE (técnico 9.2.5).
- Corregido en la revisión de la PR #74: la comunicación vigente es la última (por fecha de la nota y orden de registro), no cualquiera que coincida; volver a una decisión ya comunicada antes de otra exige comunicar de nuevo, los avisos del worker ordenan las comunicaciones y los hitos se cumplen con la primera de la racha final (tests REQ-TRA-002 de dominio, avisos y HTTP). Además, una decisión ya comunicada a la AC no se mueve de línea (409). Queda para una persona la separación de funciones (solo el concesionario decide y comunica, como en peaje).
- Para T1-84: montar `crearPluginDeTrafico({ db, almacen })` en `apps/api`. Para T1-85: registrar `tareas` y `suscriptores` de `@crm/trafico/worker` y pasar REQ-TRA-002 a `hecho`.
