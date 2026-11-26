---
id: T1-04
titulo: Red ferroviaria: límites de la concesión, jurisdicción por km y puerto ConsultasDeRed con tramo, alcance y jurisdicción
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-03]
requisitos: [REQ-RED-001, REQ-RED-007, REQ-RED-020, REQ-RED-035]
requiere_humano: false
---

## Objetivo

Registrar los límites de la concesión y la provincia (y municipio, si está) de cada km, y publicar el puerto de consulta que usan sucesos y bienes (ADR 0009 §2). El puerto nace con lo mínimo y crece en las tareas que agregan cada dato.

## Criterio de aceptación

- Cada límite es un punto ramal + km con tipo (fin de concesión, empalme con otra red, frontera) y fuente; ningún tramo concesionado cruza un límite (se rechaza).
- Cada km de la red concesionada cae en exactamente una provincia; un hueco o una superposición de jurisdicciones se rechaza o se lista.
- `src/contratos.ts` exporta la interfaz `ConsultasDeRed` y sus tipos, solo tipos: cada método es `async`, recibe primero la `Conexion` del consumidor y después un objeto con la fecha de vigencia explícita, y devuelve objetos planos de solo lectura. Nace con `tramo` (ramal, km, fecha → tramo y si está dentro de la concesión) y `jurisdiccion`.
- `src/consultas.ts` implementa la interfaz con `crearConsultasDeRed()`; `contratos.ts` nunca la reexporta. La implementación se prueba contra la base, y un test verifica que una ubicación fuera de la concesión llega marcada al consumidor.
- La firma sigue el ADR 0009 §2 al pie de la letra (crece agregando métodos o campos opcionales) y queda documentada en `SPEC.md`.
- Pasa REQ-RED-001 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-02), con al menos un test que lo nombra en el título.
- Deja REQ-RED-007 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-12.
- Deja REQ-RED-020 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-12.
- Deja REQ-RED-035 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-14.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Urquiza anexo 1 (Garupá km 582,400); PBCP Belgrano anexo 1, mapa
- Circular 5, C62

## Notas

- Creada por T0-30 (planificación de la etapa 1).
