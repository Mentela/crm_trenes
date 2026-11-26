---
id: T1-01
titulo: Red: eje opcional, vigencia de calibración y estaciones, escritura en la transacción del llamador y faja POSGAR 07
etapa: 1
modulo: plataforma/red
estado: lista
depende: []
requisitos: [REQ-RED-024, REQ-RED-033]
requiere_humano: false
---

## Objetivo

Completar el núcleo de ubicación para que `modulos/red-ferroviaria` pueda cargar la red real según el ADR 0009 §1: un ramal se da de alta sin georreferenciar, la calibración y el km de cada estación tienen vigencia, y las funciones de escritura trabajan dentro de la transacción del caso de uso que las llama. Es la primera tarea de la etapa: todo lo que carga ramales depende de ella.

## Criterio de aceptación

- Un ramal se crea sin eje: `tramoEntre` y las búsquedas por km funcionan y `kmACoordenada` devuelve «sin eje» en lugar de fallar; cargar el eje después recalibra sin cambiar los km guardados.
- Los puntos fijos, el eje y el km de cada estación de `red.estaciones` guardan `vigente_desde` y su baja, y nunca se pisan: un cambio crea una versión nueva.
- `kmACoordenada`, `coordenadaAKm` y `tramoEntre` reciben la fecha de vigencia explícita; una ubicación guardada antes de un cambio de calibración se sigue leyendo con la versión vigente a su fecha.
- Las funciones de escritura (ramal, eje, puntos fijos, estación como punto) reciben la `Conexion` del llamador, no abren transacción propia ni auditan: lo hace el caso de uso del módulo.
- La salida de coordenadas elige la faja POSGAR 07 que corresponde a la longitud del punto (no siempre la faja 5) e informa su EPSG; WGS 84 sigue disponible.
- Los tests de integración corren contra la base real (PostGIS) y nombran REQ-RED-024 y REQ-RED-033.
- Deja REQ-RED-024 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-13.
- Deja REQ-RED-033 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-14.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1
- [plan/requisitos/RED.md](../requisitos/RED.md)
- `plataforma/red/SPEC.md` y la nota de T0-07 sobre el esquema del módulo
- Técnico 25.2.14.2 (Gauss-Krüger POSGAR 07)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
