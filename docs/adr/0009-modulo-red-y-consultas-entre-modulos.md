# 0009. Dónde vive la red ferroviaria y cómo la consultan los demás módulos

Estado: Propuesta · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

Al planificar la etapa 1 (T0-30) aparecen dos decisiones que el plan raíz no resuelve y sin las que no se pueden escribir las tareas de RED, SUC, BIE y AMB con «un solo módulo por tarea»:

1. **Carpeta, paquete y esquema del módulo de red.** [PLAN.md](../../plan/PLAN.md) ubica RED en `plataforma/red` + `modulos/red`. `plataforma/red` ya existe (T0-07) como paquete `@crm/red` con el esquema `red` (líneas, ramales, eje calibrado, puntos fijos, estaciones). Un `modulos/red` chocaría en las dos cosas: el nombre de paquete `@crm/red` ya está tomado, y el migrador deriva el esquema del nombre de la carpeta, así que los dos migrarían `red` y `descubrirFuentes` lo rechaza. T0-07 lo dejó anotado: «hay que decidir el nombre del esquema del módulo antes de crearlo».
2. **Lecturas sincrónicas de datos de otro módulo.** ADR 0001 dice que un módulo solo importa `@crm/<otro>/contratos` y nunca consulta tablas de otro esquema; ADR 0003 cubre reaccionar a eventos. Ninguno dice cómo un módulo **lee en el momento** un dato maestro de otro. La etapa 1 lo necesita en varios lugares:
   - SUC, al dar de alta y derivar un suceso: si el km está dentro de la concesión (REQ-RED-001), la provincia de la jurisdicción (REQ-RED-020, para REQ-SUC-003 y REQ-SUC-023), los pasos a nivel cercanos (REQ-RED-013, para REQ-SUC-032 y REQ-SUC-035) y quién mantiene y opera el tramo (REQ-RED-006).
   - BIE, al dar de alta un bien: rechazarlo si cae fuera del anexo I (REQ-BIE-008, «según RED»).
   - Cualquier módulo: la ficha de una ubicación (REQ-RED-035, «que cualquier módulo pueda saber qué hay y qué rige en un punto de la red»), a una fecha (REQ-RED-033).

   Lo mismo va a pasar en la etapa 2 (BOL y TRA leen la red; ACC lee la clase de vía para REQ-RED-028).

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Toda la red en `plataforma/red` (esquema `red`): catálogo de tramos, capas de atributos, PaN, OdA, importación, discrepancias, inventario de inicio, rutas HTTP y pantallas | Cualquier módulo importa `@crm/red` y consulta directo, sin patrón nuevo; coincide con «la ubicación es de la plataforma» (REQ-PLA-007) | La plataforma pasa a tener flujos de negocio, rutas, pantallas y eventos propios; contradice «la plataforma la define una persona, los módulos la usan»; RED queda fuera del control de límites entre módulos | Bajo |
| B. Módulo `modulos/red-ferroviaria` (paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria`) dueño del catálogo y sus flujos; `plataforma/red` queda como núcleo de ubicación (ramal, eje, calibración, conversión de coordenadas). Las lecturas de otro módulo pasan por un **puerto de consulta**: `contratos.ts` exporta la interfaz y sus tipos (por ejemplo `ConsultasDeRed.ubicacion(ramal, km, fecha)`), el módulo la implementa y las apps (`apps/api`, `apps/worker`) la inyectan al registrar al consumidor | Respeta ADR 0001 tal como está escrito (solo se importan tipos de `contratos`); el consumidor se prueba con una implementación de la interfaz contra su propia base; el módulo se podría separar en servicio sin cambiar consumidores | Patrón nuevo de composición en las apps; cada consumidor recibe dependencias al registrarse | Bajo |
| C. Como B, pero `contratos.ts` exporta funciones de consulta que reciben la transacción (`ubicacion(trx, ramal, km, fecha)`) | Más simple que B: sin inyección | `contratos` deja de ser solo tipos y eventos: el consumidor arrastra código del otro módulo; separar el módulo después obliga a tocar a todos los consumidores | Bajo |
| D. Como B, pero sin lecturas sincrónicas: cada consumidor mantiene su propia proyección alimentada por los eventos de RED | Desacople máximo | Datos duplicados en cada consumidor, consistencia eventual en validaciones de alta (REQ-BIE-008), y la consulta «a una fecha» (REQ-RED-033) replicada en cada uno | Medio |

## Decisión

Pendiente. Propuesta: **opción B**, con estos nombres:

- `modulos/red-ferroviaria`, paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria`. Es dueño de tramos, alcance, situación, responsables, capas de atributos (clase, velocidad, carga, superestructura, régimen), estaciones con tipo y patios, desvíos particulares, PaN, OdA, otros activos, jurisdicción, zonas, límites, importación de los listados del pliego, discrepancias e inventario de inicio.
- `plataforma/red` sigue siendo el núcleo de ubicación. Suma la escritura de ramales, ejes y puntos fijos como funciones que reciben la transacción (sin auditoría propia), que `modulos/red-ferroviaria` llama dentro de su caso de uso con auditoría y outbox, y la salida de coordenadas en la faja POSGAR 07 que corresponda.
- El puerto de consulta se vuelve el patrón general para leer datos de otro módulo: interfaz y tipos en `contratos.ts`, implementación en el módulo dueño (`src/consultas.ts`), inyección en las apps. Una consulta del puerto nunca escribe.

Si se elige A, el plan de la etapa 1 cambia poco: las tareas de `modulos/red-ferroviaria` pasan a `plataforma/red` y las de los consumidores importan `@crm/red` directo.

## Consecuencias

- Positivas: las tareas de la etapa 1 quedan con un solo módulo cada una, y SUC, BIE y AMB se pueden construir en paralelo a RED probando contra una implementación de la interfaz.
- Negativas o riesgos: hay que documentar el patrón de composición en `docs/arquitectura.md` con un ejemplo y que `herramientas/limites.mjs` siga aceptando solo `contratos` (ya lo hace).
- Qué tiene que respetar el código: un módulo nunca importa la implementación de otro, solo la interfaz de su `contratos.ts`; la consulta recibe la fecha de vigencia explícita; los datos personales reservados nunca salen por un puerto de consulta.
- Cuándo revisar: si una consulta entre módulos aparece en un camino caliente (más de 300 ms p95) y conviene una proyección local (opción D) para ese caso puntual.
