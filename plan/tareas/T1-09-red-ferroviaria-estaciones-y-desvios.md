---
id: T1-09
titulo: Red ferroviaria: estaciones, apeaderos, puertos, patios y desvíos particulares con coordenadas DMS
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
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
