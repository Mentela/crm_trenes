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

- Exporta todas las tablas de un esquema con un manifiesto (tabla, filas, huella SHA-256 de cada archivo) y una verificación que detecta un archivo alterado.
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
