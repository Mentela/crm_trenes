---
id: T1-12
titulo: Red ferroviaria: obras de arte con su calificación y otros activos de la taxonomía del técnico 26.1.1
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-09, T1-10]
requisitos: [REQ-RED-007, REQ-RED-017, REQ-RED-018, REQ-RED-019, REQ-RED-020]
requiere_humano: false
---

## Objetivo

Importar el inventario de obras de arte (OdA) con su calificación fechada y registrar el resto de los activos por ramal y km con la taxonomía del técnico 26.1.1.

## Criterio de aceptación

- Cada OdA tiene ramal, km, tipo, longitud o luz y material; un puente sin el dato de tablero abierto o cerrado sale en el listado para relevar; los códigos de estado (B, R, M, MB, EA, CB, FB, CR, ES) se guardan con su significado; las filas «eje de estación» de Urquiza no se cargan como OdA.
- La calificación se guarda con fecha, origen (inventario inicial o inspección) e inspector; la vigente a una fecha es la última anterior; la del inventario inicial no se pisa; «MB» se toma como «bueno» y conserva el valor original.
- Un activo se registra con su clase de la taxonomía, ramal y km (puntual) o km desde y hasta (lineal), y opcionalmente vinculado a otro (la barrera a su PaN, el ADV a su patio); una clase sin listado aparece en el tablero de la carga con cero elementos y «pendiente de relevamiento».
- Una OdA o estación importada más allá de un límite de la concesión (T1-04) se carga marcada «fuera de la concesión» y sale en el informe de carga; una OdA con provincia distinta de la del tramo también.
- El puerto `ConsultasDeRed` crece con las OdA a menos de una distancia dada.
- Pasa REQ-RED-007 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-04), con al menos un test que lo nombra en el título.
- Pasa REQ-RED-017 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-020 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-04, T1-10), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Belgrano anexo 1, p. 57–88; San Martín anexo 1, p. 28–33; Urquiza anexo 1, p. 30–38
- Técnico 26.1.1, 27.9.1; anexo IV 5.3.1

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-12, variante autónoma de delta4c-dev:feature; sin pantallas ni rutas HTTP, que son de T1-15 y T1-16):
  1. Dominio con tests: `dominio/obrasDeArte.ts` (lectura de la planilla de OdA, códigos de estado con su significado, «eje de estación», calificación inicial, listado para relevar, validación y vigencia de la calificación), `dominio/activos.ts` (taxonomía del técnico 26.1.1, alta puntual o lineal con vínculo, tablero) y `limiteSuperado` en `dominio/limites.ts`; motivo `eje-de-estacion` en `informeDeCarga.ts`.
  2. Migración `0012-obras-de-arte-y-activos.sql`: `obras_de_arte`, `calificaciones_de_obras_de_arte` (solo se agregan; una de inventario inicial por OdA) y `activos`, inalterables como el resto del esquema; test en `db/obrasDeArte.test.ts`.
  3. Casos de uso con tests contra la base: `importarObrasDeArte`, `calificarObraDeArte`, `obrasDeArteALaFecha`, `obrasDeArteParaRelevar`, `calificacionesDeObraDeArte`, `obrasDeArteCercanas`, `registrarActivo`, `activosALaFecha`, `tableroDeLaCarga`; `puntosALaFecha` suma `alcance`.
  4. Puerto: `ConsultasDeRed.obrasDeArteCercanas` (opcional, ADR 0009 §2).
  5. SPEC.md (datos, dos secciones, puerto y tres eventos), requisitos y `docs/arquitectura.md`.
- Hecho: todo lo del plan. `pnpm verificar` en verde (lint, tipos, límites, trazabilidad, 256 archivos y 2357 tests). REQ-RED-007, REQ-RED-017, REQ-RED-018, REQ-RED-019 y REQ-RED-020 pasan a `hecho` con tests que los nombran. Decisiones:
  - Fixtures en `fixtures/obras-de-arte/` con la misma planilla para las tres líneas; las filas «cotejar» se cotejan con el PDF y el de Belgrano es de ejemplo (sus páginas quedaron fuera de la extracción de las fuentes; solo está la leyenda de códigos de la p. 88). «Guarda balasto», que la leyenda nombra sin código, no tiene código y no se reconoce.
  - Las filas de «eje de estación» no se cargan: quedan en el informe con `eje-de-estacion` y se cuentan en `filas.referencias` (no en `rechazadas`). Una más allá de un límite (Posadas km 598,199) sale además con `fuera-de-la-concesion`. Las estaciones registradas con `registrarPunto` (no hay importación de estaciones con km) se marcan en la lectura: `puntosALaFecha` trae `alcance` contra los límites que rigen en la fecha consultada.
  - Fuera de la concesión es lo que queda estrictamente más allá del límite, del lado de las progresivas mayores (como la carga del listado de ramales); justo en el límite sigue dentro. El alcance de la OdA se fija al cargarla con los límites vigentes de la carga y es parte de lo que identifica a la fila: si después se registra un límite nuevo, reimportar el mismo archivo rechaza esas filas como «ya cargada con otros datos» y hay que revisarlas a mano.
  - Calificación: la del inventario inicial sale del primer código B, R, M o MB del estado general, a la fecha de la carga y sin inspector (es el anexo del pliego). «MB» → «bueno» con el valor original (interpretación del requisito). La vigente a una fecha es la última con fecha **anterior** a ese día, como dice el criterio de REQ-RED-018 (una inspección del mismo día rige desde el siguiente; lo corrigió T1-100); una inspección de la fecha del inventario inicial o anterior se rechaza para que la inicial no se pise.
  - El tablero tiene una fila por clase de la taxonomía (12 clases en las 7 categorías del 26.1.1). OdA y PaN tienen listado propio y cuentan desde su inventario; las demás clases, en cero, salen «pendiente de relevamiento». El vínculo de un activo tiene que existir y ser del mismo ramal.
  - `obrasDeArteCercanas` es **opcional** en la interfaz (ADR 0009 §2), como `estacionesCercanas` y `pasosANivelCercanos`.
- Revisión: la sesión no tenía herramienta para lanzar subagentes; la revisión de `/delta4c-dev:revision` la hizo el mismo agente con los criterios de `revisor-codigo` y `revisor-seguridad` (SQL parametrizado, candado por línea en la importación y por OdA en la calificación, índice único parcial y triggers de inalterabilidad, tests sin aflojar). Se corrigió la lectura de calificaciones para usar `= any(array)` en vez de una lista `in` con un parámetro por OdA. Conviene que la persona que integra repita la revisión con revisores en contexto limpio.
- Para otras tareas (fuera del módulo): las rutas HTTP y las pantallas del inventario de OdA, la calificación y el tablero de la carga son de T1-15 y T1-16; el uso de `obrasDeArteCercanas` y de la calificación para las multas del anexo IV 5.3.1.2 es de MAN.
- Corregida por T1-158 (2026-12-01, revisión de la PR #172): se quitó la marca «validar con el asesor» sobre la lectura inclusiva; la regla vigente es la de T1-100 (la última anterior a ese día).
