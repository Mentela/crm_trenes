---
id: T1-10
titulo: Red ferroviaria: inventario de pasos a nivel con protección y zona versionadas
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-05]
requisitos: [REQ-RED-013, REQ-RED-020]
requiere_humano: false
---

## Objetivo

Importar los listados de cruces de las tres líneas como inventario de pasos a nivel (PaN), con la protección y la zona urbana versionadas para que mantenimiento sepa qué régimen de multa aplica cada día.

## Criterio de aceptación

- Cada PaN tiene ramal, km, denominación, provincia, tipo, protección, zona urbana sí o no y presencia de P.1 y P.3; lo que el anexo no trae queda «sin dato» y sale en un listado para relevar.
- El listado de PaN de un tramo devuelve los que caen entre dos km; la protección y la zona se versionan con fecha.
- Un PaN cuya provincia en el anexo no coincide con la jurisdicción del tramo (T1-04) sale en el informe de carga.
- El puerto `ConsultasDeRed` crece con los PaN a menos de una distancia dada (los usa sucesos para la recurrencia).
- Pasa REQ-RED-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-RED-020 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-12.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Belgrano anexo 1, p. 25 y ss.; San Martín anexo 1, p. 35–77; Urquiza anexo 1, p. 40–53
- Técnico 27.10.1 y 27.10.4; anexo IV 5.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
