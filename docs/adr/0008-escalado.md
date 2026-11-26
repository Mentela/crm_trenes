# 0008. Escalado vertical, escrito como horizontal

Estado: Propuesta (se acepta al integrar la PR del plan raíz) · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

Cientos de usuarios internos, carga estable con picos en incidentes, 24 h de disponibilidad (técnico 9.2.2) y metas de 300 ms p95 y alertas en menos de 5 s.

## Decisión

Una instancia de API y una de worker, más grandes si hace falta, sobre base gestionada con réplica en otra zona. Desde el día uno: sin estado en memoria entre requests, archivos en S3, tareas programadas con lock de pg-boss, trabajo lento en cola, handlers idempotentes, configuración por entorno, health check y apagado prolijo. Lecturas caras con vistas precalculadas por módulo; la red ferroviaria cacheada con invalidación por evento.

## Consecuencias

- Pasar a varias instancias cuesta configuración, no reescritura.
- Cuándo revisar: p95 > 300 ms sostenido, más de 2.000 usuarios concurrentes o más de 50 posiciones de tren por segundo.
