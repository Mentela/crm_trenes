---
id: T1-12
titulo: Red ferroviaria: obras de arte con su calificación y otros activos de la taxonomía del técnico 26.1.1
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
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
