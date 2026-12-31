---
id: T2-84
titulo: Worker: registrar los suscriptores y tareas de boletines y STC con sus puertos
etapa: 2
modulo: apps/worker
estado: lista
depende: [T2-49, T2-62, T2-68, T2-74, T2-83, T2-69, T2-71]
requisitos: []
requiere_humano: true
---

## Objetivo

Registrar en el worker los suscriptores y tareas programadas de boletines y STC (alertas, relojes, latidos del enlace, conciliación de restricciones) con sus puertos.

## Criterio de aceptación

- `registro.ts` suma las fábricas de boletines y STC desde `composicion.ts`, con `ConsultasDeRed` y el adaptador del STC de la línea.
- Test de integración con pg-boss real: un suceso dado de alta crea su boletín de incidente, un renglón emitido llega al simulador y vuelve su acuse, y sin latidos el enlace pasa a «caído».
- **Sin puerto de huella en el worker:** la exportación de REQ-STC-022 de [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md) es una ruta de la API (criterio «Rutas con `config.permiso` y OpenAPI»), así que el puerto de huella lo cablea [T2-83](T2-83-api-montar-boletines-y-stc.md) y el worker no lo recibe. Test de composición: ninguna fábrica de STC que registra el worker pide ese puerto (si la firma final de T2-69 lo pidiera, la tarea lo cablea como T2-83, con `leerAnclajes()` sobre el almacén de anclas con la credencial de solo lectura, con su test, y lo anota en Notas).
- Cada tarea programada que T2-69 exporte para STC (la lista queda en la nota de cierre de [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md); si no la deja, la tarea la saca de lo que exporta `modulos/stc` y la anota en Notas) queda registrada con su nombre y su cron, y el test de arranque lo comprueba una por una. Si T2-69 no exporta ninguna, el test de arranque afirma que el worker no registra tareas programadas de STC fuera de las de los relojes y los latidos del enlace.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `plan/tareas/T1-85-worker-registrar-stc-y-trafico.md`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-62, T2-68 y T2-74 a depende, porque su test usa los latidos del enlace (T2-62), el envío de restricciones al STC (T2-68) y el acuse en boletines (T2-74).
- Ajustada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md) (revisión de la PR de plan #309): se revisó si la exportación de STC corre en el worker (no: es una ruta de la API de T2-69), así que el puerto de huella va solo en T2-83. Suma T2-69 a depende para registrar las fábricas de STC con su firma final; T2-69 es humana, como esta.
- Ajustada el 2026-12-31 por [T2-126](T2-126-plan-los-datos-vacios-no-se-guardan-como-cero-y-seguimientos.md): espera a [T2-71](T2-71-boletines-distribucion-seguimiento-y-confidencialidad.md), por el mismo motivo que T2-83.
