---
id: T2-83
titulo: API: montar boletines y STC con el adaptador del sistema conectado e inyectar ConsultasDeRed
etapa: 2
modulo: apps/api
estado: lista
depende: [T2-48, T2-61, T2-62, T2-72, T2-69, T1-288, T2-98, T2-71]
requisitos: []
requiere_humano: true
---

## Objetivo

Montar el plugin de boletines e inyectar en STC el adaptador que corresponde al sistema conectado de cada línea (T1-81: hoy el simulador de T2-61) y el puerto de red. Todo lo de STC y boletines lo aprueba una persona.

## Criterio de aceptación

- `composicion.ts` elige el adaptador del STC según la configuración del sistema conectado de la línea; el arranque en producción sigue fallando con simulador o licencia vencida (T1-84); boletines y STC reciben `crearConsultasDeRed()`.
- **Puerto de huella de STC (T2-69; ADR 0020, punto 5; ADR 0021, punto 4):** `composicion.ts` arma el puerto inyectado con el que `modulos/stc` obtiene la huella de la cadena para la exportación de REQ-STC-022, con `leerAnclajes()` de `@crm/auditoria` (T1-288) sobre el almacén de anclas de `@crm/archivos` (`crearAlmacenDeAnclas`, T1-287) con la credencial de **solo lectura** de la API (`s3:ListBucketVersions` y `s3:GetObjectVersion`, ADR 0021). Si la API ya arma ese almacén y ese lector para la verificación para terceros (T1-257), se reusa la misma instancia, sin un segundo cliente ni otra configuración. `modulos/stc` no importa `@crm/archivos` ni `@crm/auditoria` para esto: recibe el puerto. El puerto devuelve el `{ secuencia, huella }` de un ancla publicada (la última no posterior al corte pedido), nunca la huella cruda de la cabeza.
- Test de composición contra PostgreSQL y MinIO reales, con `REQ-STC-022` en el título: con un anclaje publicado en el bucket de anclas de prueba, la exportación armada por la composición trae esa secuencia y esa huella (y no la de la cabeza, si hay registros posteriores); con el almacén de anclas caído o con una manipulación (por ejemplo una segunda versión de una clave), la exportación falla con el error propio de T2-69 y no sale sin huella ni con otra.
- Test de arranque: los plugins quedan registrados bajo su prefijo, toda ruta declara `config.permiso`, el OpenAPI las incluye y ningún módulo importa el adaptador de STC (revisión de imports).

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `plan/tareas/T1-84-api-asignaciones-y-montaje-stc-trafico.md`
- [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md) (criterio «La huella de la cadena sale por `anclarCabeza()`»); [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md), punto 5; [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), punto 4; revisión de la PR de plan #309 (sesión del 2026-12-14/15).

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-62 a depende, porque inyecta el adaptador del STC en el módulo cuya recepción y estado del enlace crea T2-62.
- Ajustada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md) (revisión de la PR de plan #309, medio): cablea el puerto de huella de [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md) y suma T2-69 y T1-288 a depende (el puerto lo define T2-69 y `leerAnclajes()` lo da T1-288). Las dos son humanas, como esta.
- **REQ-STC-022 no se cierra acá:** pasa a `Estado: hecho` por [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md), que tiene el requisito y su test de dominio. Esta tarea solo suma el test de composición con `REQ-STC-022` en el título (por eso `requisitos: []`); no se usa para cerrar el requisito.
- Ajustada el 2026-12-30 por [T1-629](T1-629-plan-registros-al-dia-despues-de-la-587.md) (revisión de la PR #625): suma [T2-98](T2-98-worker-registrar-el-suscriptor-de-precauciones-de-la-red.md) a depende. Si boletines publica una precaución antes de que el worker tenga registrado el suscriptor de la red, ese evento no le llega nunca.
- Ajustada el 2026-12-31 por [T2-126](T2-126-plan-los-datos-vacios-no-se-guardan-como-cero-y-seguimientos.md): espera a [T2-71](T2-71-boletines-distribucion-seguimiento-y-confidencialidad.md). Hasta que esté, el acceso a un boletín de incidente queda en el ramal con que se cargó el suceso (revisión de la PR #690).
