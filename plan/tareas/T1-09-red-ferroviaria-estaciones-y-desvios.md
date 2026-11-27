---
id: T1-09
titulo: Red ferroviaria: estaciones, apeaderos, puertos, patios y desvíos particulares con coordenadas DMS
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-05]
requisitos: [REQ-RED-012]
requiere_humano: false
---

## Objetivo

Cargar los puntos de la red de los anexos 1 y 2. La estación como punto (ramal, km, nombre) es de `plataforma/red` (`red.estaciones`, con la vigencia de T1-01); este módulo guarda solo sus atributos con el `id` de `red.estaciones` como referencia, sin una segunda tabla de estaciones (ADR 0009 §1).

## Criterio de aceptación

- Cada punto tiene tipo, nombre, ramal y km; los patios, km de inicio y fin de límite; un desvío particular, empalme (ramal y km), titular y fechas de habilitación y baja.
- «Desvíos particulares habilitados a una fecha» devuelve solo los vigentes ese día.
- Las coordenadas en grados, minutos y segundos del anexo 2 se convierten a decimales y se guardan junto a las originales; una conversión inválida queda en el informe de carga.
- El puerto `ConsultasDeRed` crece con las estaciones a menos de una distancia dada.
- Pasa REQ-RED-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1
- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Urquiza anexo 1, p. 27–28; anexo 2 de cada línea
- Reglamento operativo art. 14 y 310

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-09, variante autónoma de delta4c-dev:feature; sin pantallas ni rutas HTTP, que son de T1-15 y T1-16):
  1. Dominio con tests: `convertirDms` (`dominio/coordenadas.ts`), puntos, patios y desvíos (`dominio/puntos.ts`), lectura del anexo 2 con su informe (`dominio/anexo2.ts`); motivos nuevos `coordenada-invalida` y `punto-desconocido` en `informeDeCarga.ts`.
  2. Migración `0009-puntos-y-desvios-particulares.sql`: `puntos_de_la_red` (atributos con el id de `red.estaciones`, sin segunda tabla de estaciones, ADR 0009 §1), `coordenadas_de_puntos` (original y decimal) y `desvios_particulares` (habilitación y baja con sus actos en `cambios`); inalterables como el resto del esquema.
  3. Casos de uso con tests contra la base: `registrarPunto`, `puntosALaFecha`, `importarCoordenadasDelAnexo2`, `registrarDesvioParticular`, `darDeBajaDesvioParticular`, `desviosParticularesHabilitados`, `estacionesCercanas`.
  4. Puerto: `ConsultasDeRed.estacionesCercanas(conexion, { ramal, km, fecha, distanciaKm })`.
  5. SPEC.md (datos, sección nueva, puerto y cuatro eventos) y REQ-RED-012 a hecho.
- Hecho: todo lo del plan. `pnpm verificar` en verde (lint, tipos, límites, trazabilidad, 237 archivos y 2211 tests). Decisiones:
  - Un patio es un punto más de `red.estaciones` (tipo `patio`) con sus límites; como `red.estaciones` es única por ramal y nombre, el patio lleva su propio nombre («Patio Concordia»). Los límites del patio no se versionan todavía: un cambio de límites quedaría para la tarea que lo pida.
  - El anexo 2 no trae km: la importación busca la estación ya cargada por ramal y nombre (sin tildes, mayúsculas ni puntos); si no está o es ambigua, la fila queda rechazada (`punto-desconocido`). Sin hemisferio, la coordenada toma el de la columna del anexo (latitud sur, longitud oeste); el hemisferio norte o este y lo que cae fuera de la zona de la concesión se rechazan.
  - `estacionesCercanas` es **opcional** en la interfaz (ADR 0009 §2: el puerto crece con métodos opcionales), porque sucesos y bienes implementan `ConsultasDeRed` en memoria y un método obligatorio los rompería sin poder tocarlos en esta tarea. `crearConsultasDeRed()` devuelve `Required<ConsultasDeRed>`. La distancia es sobre las progresivas del ramal (la distancia justa cuenta), no en línea recta.
  - No se controla que el empalme de un desvío caiga dentro de un tramo concesionado vigente («Interpretación: validar con el asesor»).
  - Los datos de las planillas de los tests son inventados y lo dicen; no hay fixtures del anexo 2 porque los hallazgos no transcriben coordenadas: hay que transcribirlas del PDF.
- Revisión: la sesión no tenía herramienta para lanzar subagentes; se hizo la revisión de `/delta4c-dev:revision` con los criterios de `revisor-codigo` y `revisor-seguridad` en esta misma sesión (SQL parametrizado, concurrencia de la importación con el candado por línea y de la baja con `for update`, tests sin aflojar). Conviene que la persona que integra repita la revisión con revisores en contexto limpio.
