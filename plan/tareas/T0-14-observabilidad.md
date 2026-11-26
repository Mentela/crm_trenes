---
id: T0-14
titulo: Observabilidad: OpenTelemetry en API y worker
etapa: 0
modulo: plataforma/observabilidad
estado: hecha
depende: [T0-11]
requisitos: []
requiere_humano: false
---

## Objetivo

Paquete `@crm/observabilidad`: trazas y métricas con OpenTelemetry (exportador OTLP configurable, apagado por defecto en tests), métricas de latencia por ruta y de relojes vencidos.

## Criterio de aceptación

- Un request genera una traza con el traceId que aparece en el log
- Métrica de latencia p95 por ruta disponible
- Sin exportador configurado no hace nada ni falla

## Fuentes

- docs/arquitectura.md#observabilidad

## Notas

- Plan (variante autónoma): 1) configuración por las variables estándar de OpenTelemetry (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`, `OTEL_METRIC_EXPORT_INTERVAL`, `OTEL_SDK_DISABLED`), validada al arrancar; 2) `iniciarObservabilidad` con proveedores de trazas y métricas propios (sin registro global) y modo apagado sin exportador; 3) instrumentación de Fastify donde el id del request es el traceId; 4) histograma de latencia por método y patrón de ruta y cálculo del p95; 5) `trazarTarea` para el worker y `observarRelojesVencidos`; 6) helper de pruebas en memoria; 7) test del envío OTLP real contra un receptor HTTP local. No hizo falta ADR: OpenTelemetry ya está decidido en docs/arquitectura.md#observabilidad.
- Hecho: paquete `@crm/observabilidad` (`plataforma/observabilidad`) con OpenTelemetry 2.12.1 (API 1.9.1, exportadores OTLP/HTTP 0.223.1). Criterios: la traza de cada request tiene el mismo traceId que el log (`http.test.ts`, «un request genera una traza con el traceId que aparece en el log»); `http.server.request.duration` por método y ruta con buckets que incluyen 0,3 s (el disparador de escalado) y `latenciasPorRuta` da el p95 de cada ruta (`http.test.ts` y `percentiles.test.ts`); sin exportador no se crean trazas ni métricas, cada request sigue con su traceId y `apagar` no espera a nadie (`http.test.ts`, «sin exportador configurado»). Un colector que rechaza no corta requests ni el apagado, y cada envío fallido (también los periódicos, que el SDK solo manda a su `diag` mudo) se avisa una vez a `alFallar` (`otlp.test.ts`).
- Decisiones: el traceId lo genera siempre el servidor (no se continúa un `traceparent` entrante), igual que el request-id de T0-11. La ruta va con su patrón (`/sucesos/:id`) y los 404 sin ruta en una sola serie `(sin ruta)`: ni ids ni query string en trazas o métricas. Sin endpoint, el traceId sale de 16 bytes aleatorios en hex, el mismo formato W3C que con trazas. No se registra un proveedor ni un context manager global, así que todavía no hay spans hijos automáticos (base, HTTP saliente); si hace falta, es una tarea aparte.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_14 pnpm verificar` en verde (lint en 258 archivos, typecheck, límites: 13 paquetes; trazabilidad: 277 requisitos, 9 hechos; 66 archivos y 618 tests; cobertura del paquete: 100 % de ramas salvo `observabilidad.ts`, 90 %). La tarea no tiene requisitos asociados, así que los tests nombran el criterio de aceptación en lugar de un REQ. Tras integrar `origin/desarrollo` una corrida falló solo en `plataforma/db/src/plantilla.test.ts` (REQ-PLA-002: 1161 ms contra el tope de 1 s, con el Postgres compartido por varios agentes); la corrida siguiente pasó entera sin cambios.
- Revisión: la sesión no tenía herramienta para lanzar revisores independientes; se hizo una revisión propia del diff contra esta spec. Hallazgo corregido: los envíos periódicos de métricas que fallaban se perdían en silencio (el lector periódico no rechaza el flush y el SDK los manda a `diag`); ahora cada exportador OTLP avisa su falla, con un test que no fuerza el envío.
- Fuera de alcance (otros paquetes; conviene abrir tareas): 1) `apps/api`: crear la observabilidad con `configuracionDesdeEntorno(process.env, "api")`, pasar `instrumentacionHttp(obs).genReqId` en lugar de `randomUUID` y llamar `registrar(app)` antes de las rutas; `apps/api/src/log.test.ts` espera un traceId de 36 caracteres (UUID) y con trazas pasa a 32 hex, así que esa tarea tiene que ajustar ese test; `alFallar` al log con `warn` y `obs.apagar()` en el apagado prolijo. 2) `apps/worker`: envolver cada `Suscriptor` y `TareaProgramada` con `trazarTarea` y publicar `observarRelojesVencidos` con la lectura de cada módulo (necesita que `@crm/plazos` o los módulos expongan el conteo). 3) `.env.example` (archivo de la raíz): documentar `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS` (credenciales del colector), `OTEL_SERVICE_NAME` y `OTEL_METRIC_EXPORT_INTERVAL`. 4) Reglas de alerta en el colector/backend: p95 > 300 ms sostenido y `crm.relojes.vencidos` > 0.
