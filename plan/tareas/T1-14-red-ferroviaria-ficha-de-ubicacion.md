---
id: T1-14
titulo: Red ferroviaria: ficha de una ubicación por ramal y km o por coordenada, con todo lo que rige a una fecha
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-06, T1-08, T1-11, T1-12, T1-13]
requisitos: [REQ-RED-033, REQ-RED-035]
requiere_humano: false
---

## Objetivo

Agregar al puerto `ConsultasDeRed` la ficha completa de una ubicación, que cualquier módulo usa para saber qué hay y qué rige en un punto de la red a una fecha.

## Criterio de aceptación

- Dados un ramal, un km y una fecha (o una coordenada, que se proyecta al eje), la ficha devuelve el tramo, si está dentro de la concesión, la situación, los responsables, la clase (recibida, actual, exigida y meta), la velocidad, la carga por eje, la provincia, la zona y los PaN, OdA y estaciones a menos de la distancia pedida, con sus km.
- La ficha a una fecha pasada devuelve exactamente lo que regía ese día (test con cambios en varias capas después de esa fecha).
- La ficha nunca devuelve datos personales reservados ni filtra por usuario (ADR 0009 §2).
- Pasa REQ-RED-033 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-01, T1-03), con al menos un test que lo nombra en el título.
- Pasa REQ-RED-035 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-04), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico 9.2.1 inc. 2 y 25.3.7.10

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-14): 1) tests de integración de `ConsultasDeRed.ficha` contra la base real (`src/consultasDeFicha.test.ts`), uno por criterio; 2) tipos `ConsultaDeFicha`, `FichaDeUbicacion`, `ProyeccionAlEje`, `ClaseDelKm` y el método opcional `ficha` en `contratos.ts` (ADR 0009 §2: el puerto crece con métodos opcionales); 3) `src/aplicacion/ficha.ts`: validación y proyección de la coordenada al eje (`coordenadaAKm` de `@crm/red`; sin ramal, el de eje vigente más cercano); 4) `ficha` en `consultas.ts`, que reúne tramo, situación, responsables, capas, jurisdicción, zona y cercanías; 5) SPEC.md.
- Hecho: la ficha devuelve ramal, km, proyección (si fue por coordenada), si está dentro de la concesión, tramo, situación (sin el `cambio`, que dice quién la cargó), responsables, clase con la meta a la fecha (TdP desde la consulta o desde `crearConsultasDeRed({ tomaDePosesion })`; sin TdP la meta queda `null`), velocidad, carga por eje, jurisdicción, zona y las estaciones, PaN y OdA a menos de la distancia pedida. `tramo` y la ficha comparten `tramoDelKm` y `capasDelKm` (refactor sin cambio de comportamiento).
- Decisión: «exactamente lo que regía ese día» se prueba como las mismas versiones con los mismos valores; lo único que puede cambiar en una ficha pasada es el `vigenteHasta` de una versión que dejó de regir después (es la baja de esa versión, no otro dato).
- Para revisar en otra tarea: `ConsultasDeRed.tramo` sigue devolviendo la situación con su `cambio`, que incluye `autor` (el identificador de quien la cargó). La ficha lo quita; quitarlo de `tramo` sería un cambio incompatible del puerto (ADR 0009 §2) y no se hizo acá.
- Revisión: no había herramienta de subagentes en esta sesión; la revisión con los criterios de revisor-codigo y revisor-seguridad la hizo el mismo agente (encontró y corrigió: capas consultadas dos veces en la ficha, y `obras`/`tomaDePosesion` sin validar).
