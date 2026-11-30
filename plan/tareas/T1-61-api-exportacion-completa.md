---
id: T1-61
titulo: API: exportación completa en formato abierto con la cadena de auditoría verificable
etapa: 1
modulo: apps/api
estado: bloqueada
depende: [T1-56, T1-60, T1-86]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Exponer la entrega de datos del final de la concesión: todos los esquemas exportados con `@crm/db` (T1-56) más la cadena de auditoría y su verificación.

## Criterio de aceptación

- La exportación incluye todos los esquemas y la auditoría, con un manifiesto único de huellas.
- La verificación recalcula la cadena de auditoría con `@crm/auditoria` y detecta una alteración.
- La ruta exige el rol de administración de T1-86 con su chequeo explícito (no alcanza con `config.permiso` de leer, que pasa cualquier rol que lea); un subcontratista, un operador o la CNRT recibe 403 (test de integración con cada uno).
- Corre como trabajo (no en el request), pide los datos reservados con `incluirReservados` de T1-56 y queda auditada: quién la pidió, cuándo y el manifiesto.
- El archivo generado se guarda en `@crm/archivos` bajo el prefijo `exportaciones/`, cifrado del lado del servidor; la descarga es por `urlFirmada` de vida corta (5 min por omisión), solo para quien la pidió y con el rol vigente, y cada descarga queda auditada.
- Pasa REQ-PLA-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-56), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md)
- Técnico 9.2.6
- `plataforma/auditoria/src/verificar.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: depende del rol de administración de T1-86 (`plataforma/identidad`, que aprueba una persona). Pasa a `requiere_humano: true` porque las tareas `requiere_humano` son hojas (T0-30, regla 9: ninguna tarea automática depende de ellas) y porque entrega los datos personales reservados de toda la concesión. T1-84, que depende de ella, ya es `requiere_humano`.
- Bloqueada (2026-11-30, agente autónomo): hace falta una decisión de arquitectura, escrita en [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md) (`Propuesta`). No se escribió código en `apps/api`. Lo comprobado en la base `crm_t1_61` con todas las migraciones del monorepo:
  - `crm_app` no tiene `SELECT` en 13 de las 122 tablas (`auditoria.cabeza`, `eventos.entregas`, `eventos.outbox`, `eventos.recepciones`, `eventos.suscripciones`, `informes.emitidos` y las siete de `red`). Sin `auditoria.cabeza`, `verificarCadena()` falla como `crm_app`; dársela contradice ADR 0011.
  - «Corre como trabajo»: por ADR 0003 y 0008 el trabajo lento lo atiende `apps/worker` con pg-boss, fuera del alcance de esta tarea; hacerlo en segundo plano dentro de la API es estado en memoria que se pierde con un reinicio.
  - `@crm/archivos` (`plataforma/archivos`) no puede guardar la entrega: `subir()` carga todo en memoria con tope de 50 MB, acepta solo PDF, PNG y JPEG, no tiene cifrado del lado del servidor y bloquea cada objeto 60 años en modo COMPLIANCE (una copia con todos los datos reservados que nadie podría borrar).
  - Hasta T1-103 el verificador de la API rechaza todo token con el rol `administracion` (notas de T1-86); T1-61 no depende de T1-103 y debería.
- Para destrabar (si se acepta la opción A del ADR): tareas nuevas en `plataforma/db` (rol `crm_exportacion` en las bases de prueba y grants de solo lectura), `plataforma/archivos` (subida en streaming, tipo empaquetado, SSE y modo sin bloqueo), `apps/worker` (el trabajo de exportación), más los archivos de control (`infra/`, `docker-compose.yml`, CI) que hace una persona; T1-61 pasa a depender de ellas y de T1-103.
