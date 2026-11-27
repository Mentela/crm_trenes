---
id: T1-56
titulo: Base: exportación de un esquema en formato abierto con manifiesto de huellas
etapa: 1
modulo: plataforma/db
estado: hecha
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
- Plan (T1-56, agente autónomo): 1) tests de integración contra una base efímera con un esquema de juguete (`sucesos` raíz con `empresa_id`, `linea` y `ramal`; `notas` hija y `adjuntos` nieta; `testigos` reservada por comentario de tabla; `sucesos.denunciante` reservada por comentario de columna); 2) `condicionDeAlcance` como fragmento SQL con alias; 3) exportación con cursor en una transacción REPEATABLE READ de solo lectura; 4) manifiesto y `verificarExportacion`; 5) entrada en `docs/arquitectura.md`.
- Hecho: [plataforma/db/src/exportacion.ts](../../plataforma/db/src/exportacion.ts), exportado desde `@crm/db`, con su test [exportacion.test.ts](../../plataforma/db/src/exportacion.test.ts). API: `exportarEsquema(db, { esquema, destino, formato: "csv" | "json", filtros, reservados?, incluirReservados?, tamanoDeLote?, alLeerLote? })`, `exportarEsquemaCompleto(db, opciones sin filtros)`, `verificarExportacion(carpeta)` y `condicionDeAlcance(alcance | null, { empresa?, linea?, ramal? })`. El filtro de una tabla es `{ condicion }` o `{ camino: [{ tabla, columna, referencia? }], condicion }` (cada paso: `columna` de la tabla anterior apunta a `tabla.referencia`, por defecto `id`; la condición va sobre la última). Falla una tabla exportada sin filtro, un filtro para una tabla que no existe y una tabla o columna reservada del llamador que no existe. Una tabla reservada que queda fuera no necesita filtro.
- Decisiones dentro del alcance: cada valor sale como su texto de PostgreSQL (`::text`, con `timezone = UTC`, `datestyle = ISO, YMD` y `extra_float_digits = 1` fijados en la transacción), así el formato es abierto, sin pérdida y determinista; las filas salen ordenadas por la clave primaria (o por la fila como texto con collation "C" si la tabla no tiene). En CSV, un campo vacío sin comillas es NULL y `""` es el texto vacío. JSON es un arreglo de objetos por tabla, con las columnas en el orden de la tabla. El manifiesto (`manifiesto.json`) no lleva fecha para que dos exportaciones iguales den el mismo manifiesto. Una columna o tabla es reservada si su comentario empieza con la palabra `reservado`.
- REQ-PLA-011 queda en `en-curso`: la exportación completa con la cadena de auditoría verificable la cierra T1-61.
- Verificación: `pnpm verificar` contra la base `crm_t1_56`. El servidor PostgreSQL compartido con otros agentes se saturó de conexiones (`too many clients`) y entró en recuperación durante varias corridas. En la última, con el servidor ya estable: lint, tipos, límites y trazabilidad en verde, y 1021 de 1022 tests en verde (los 23 de `exportacion.test.ts` incluidos). El único que falló es `plantilla.test.ts › crear y borrar una base desde la plantilla tarda menos de 1 s` (13 s), una medición de tiempo de un archivo que esta tarea no toca, en un servidor con más de 470 bases de otros agentes. Queda para que CI lo confirme en un servidor limpio.
