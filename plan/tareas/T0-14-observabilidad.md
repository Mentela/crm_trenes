---
id: T0-14
titulo: Observabilidad: OpenTelemetry en API y worker
etapa: 0
modulo: plataforma/observabilidad
estado: lista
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

- (sin notas)
