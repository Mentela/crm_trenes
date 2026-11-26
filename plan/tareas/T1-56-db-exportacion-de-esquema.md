---
id: T1-56
titulo: Base: exportación de un esquema en formato abierto con manifiesto de huellas
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: false
---

## Objetivo

Función de `@crm/db` que exporta un esquema completo en formato abierto (CSV o JSON por tabla) con un manifiesto de huellas, que usan los módulos y la exportación completa de `apps/api`.

## Criterio de aceptación

- **Filtro obligatorio:** el llamador pasa, para cada tabla del esquema, cómo filtrarla. Puede ser una condición sobre sus columnas `empresa_id`, `linea` y `ramal`, o el camino de unión hasta la tabla raíz que las tiene (las tablas hijas guardan solo el id del padre). Una tabla sin filtro hace fallar la exportación. Solo `exportarEsquemaCompleto` exporta sin filtro, y la usa únicamente T1-61. `plataforma/db` no importa `@crm/identidad`: recibe las condiciones ya armadas, Para eso esta tarea exporta `condicionDeAlcance({ empresas, lineas, ramales }, columnas)`, que recibe valores planos (sin importar identidad) y aplica la misma semántica que `cubre()` de `@crm/identidad`: una dimensión restringida deja fuera un NULL. Lleva un test de casos equivalentes a `dentroDeAlcance`. Los módulos la arman con lo que devuelve `filtroDeAlcance` y nunca escriben la condición a mano. La exportación sin filtro es una función aparte (`exportarEsquemaCompleto`), no una opción. Test con dos empresas y una tabla hija: no sale ninguna fila de la otra empresa, y una tabla sin filtro hace fallar la exportación.
- Exporta las tablas de un esquema con un manifiesto (tabla, filas, huella SHA-256 de cada archivo) y una verificación que detecta un archivo alterado.
- Las tablas y columnas de datos personales reservados (las que el esquema marca con el comentario `reservado` en su migración, más las que pase el llamador) quedan fuera por omisión; solo entran con la opción explícita `incluirReservados: true`, que el llamador tiene que auditar. El manifiesto lista lo excluido (test con una columna reservada que no sale sin la opción).
- Es determinista: dos exportaciones de los mismos datos dan las mismas huellas.
- Exporta por lotes sin cargar la tabla entera en memoria.
- Deja REQ-PLA-011 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-61.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md)
- Técnico 9.2.6

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: los datos reservados no salen por omisión.
- Ajustada por la segunda revisión de la PR #40 (sesión principal): filtro obligatorio por tabla (hallazgo confirmado: T1-54 y T1-75 prometían alcance y la función exportaba todo).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): el alcance se arma con `filtroDeAlcance` y la exportación completa es una función aparte.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): exporta `condicionDeAlcance`, el traductor del alcance a SQL que faltaba.
