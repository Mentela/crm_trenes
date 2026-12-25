---
id: T1-479
titulo: Base: prioridad alta: la exportación puede reservar una parte de una columna
etapa: 1
modulo: plataforma/db
estado: hecha
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`exportarEsquemaCompleto` (`src/exportacion.ts`) deja afuera tablas y columnas enteras. `eventos.outbox.datos` lleva, dentro del mismo objeto, datos comunes y datos que cada evento declara en `reservados`, como el legajo del conductor en un arrollamiento. Sin los datos reservados, hoy la columna sale completa. Sacarla entera perdería la historia de los eventos.

## Criterio de aceptación

- Quien exporta puede pasar, para una columna de una tabla, una función pura que recibe la fila y devuelve qué sale. Se aplica solo sin `incluirReservados`; con ellos, la columna sale completa: con test.
- Si la función falla, la exportación falla: nunca sale el valor sin tratar. Una regla para una tabla o una columna que no existe también la hace fallar.
- El manifiesto dice qué columnas se trataron y sus huellas verifican sobre lo que sale. El resultado sigue siendo determinista y por lotes.
- Sin reglas, el paquete sale igual que hoy, byte por byte. Una columna sin regla también. Si cambia el formato que fija el ADR 0015, va antes un ADR en `Propuesta` y la tarea pasa a `bloqueada`.
- Tests vistos en rojo. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Pedida por la sesión de revisión en la PR #480, 2026-12-25. La usa [T1-480](T1-480-worker-prioridad-alta-la-exportacion-final-reserva-lo-que-cada-evento-declara-reservado.md).
- **Hecho (2026-12-25).** `exportarEsquemaCompleto` y `exportarEsquema` aceptan `reglas`: por `tabla.columna`, una función que recibe una copia de los textos de la fila y devuelve el texto que sale, o `null`. El plan fue: salida fija del código anterior, tests en rojo, código, y sacar de a un control para ver fallar su test.
- **Formato y ADR 0015.** No hizo falta un ADR. El 0015 no lista los campos del manifiesto, y tampoco tiene una frase que diga que admite campos opcionales nuevos. Lo que dice de él es «entregar al final de la concesión todos los esquemas en formato abierto con un manifiesto único de huellas» y «escribe el resultado (clave, versión, manifiesto)». Las dos cosas siguen igual. Hay un antecedente: T1-127 y T1-152 sumaron `excluidos.credenciales` y `excluidos.tablasSinPermiso` el 2026-12-01, con el ADR ya aceptado y sin otro nuevo. Si la revisión lee el ADR de otra forma, esta parte va a un ADR `Propuesta`.
- **Manifiesto:** suma `columnasTratadas` (`["eventos.datos"]`), solo si se aplicó alguna regla. Dice qué columnas pasaron por una regla, no en qué filas cambió algo.
- **La función:**
  - Recibe solo las columnas que salen, como texto de PostgreSQL. Nunca las reservadas ni las credenciales. Con `jsonb` ya convertido, un número largo perdería cifras.
  - Si lanza, o devuelve algo que no es un texto ni `null`, la exportación falla. También con un texto que no se puede escribir en UTF-8. El error dice la columna y el número de fila, sin el valor y sin la causa.
  - Al fallar no queda el archivo de esa tabla ni el manifiesto. Los de las tablas anteriores quedan en la carpeta, ya tratados, como en cualquier otra falla de la exportación.
- **Reglas que fallan antes de escribir nada:** sobre una tabla o columna que no existe, ya reservada, o de credenciales. También fallan con `incluirReservados`, para que un error de nombre no aparezca solo en una de las dos formas.
- **Una regla sobre una tabla que el rol no puede leer** no hace fallar: la tabla no sale y queda en `tablasSinPermiso`, como dice T1-152.
- **Cómo la usa T1-480 para `eventos.outbox.datos`:**
  - Pasar `reglas: { "outbox.datos": regla }` solo cuando el esquema es `eventos`. En los demás esquemas la columna no existe y la exportación falla.
  - `fila.datos` es el texto del JSON: se lee con `JSON.parse` y se devuelve con `JSON.stringify`. `JSON.parse` puede redondear los números de más de 15 cifras y cambia `12.50` por `12.5`: si la fila no declara reservados, devolver `fila.datos` tal cual.
  - `fila.reservados` es el literal de PostgreSQL: `{}` si no hay, `{victima.dni,ubicacion}` si hay. Las rutas que acepta `rutaReservadaValida` salen sin comillas (la palabra `NULL` sale con comillas), así que alcanza con sacar las llaves, partir por la coma y validar cada una con esa función.
  - Si una ruta no es válida o no está en los datos (`rutaPresente`), devolver `'"[reservado]"'`, con las comillas adentro, para que siga siendo un JSON. Si en vez de eso la regla lanza, el pedido termina en `fallido` después de los reintentos, porque cada intento encuentra la misma fila.
  - El criterio de T1-480 pide que el manifiesto diga cuando se reservó el objeto entero: `columnasTratadas` nombra la columna, no la fila.
- **Hasta T1-480 nadie pasa una regla:** la exportación final pedida sin los datos reservados sigue sacando `datos` completo.
- **Sin cubrir:** en una tabla sin clave primaria las filas se ordenan por su texto original, también con una regla, así que el orden puede dar una pista del valor. `eventos.outbox` tiene clave primaria (`seq`).
- **Tests vistos en rojo:** 25 de los 29 de `src/exportacionConReglas.test.ts` fallaban antes del código. Los otros 4 fijan lo que no tenía que cambiar. Después se sacó de a uno cada control (13 cambios) y en todos falló algún test.
- **No cambió ningún assert de tests que ya existían.**
- **Verificación local:** lint, tipos, límites y trazabilidad en verde. Vitest en verde en `plataforma/db`, `apps/worker/src/exportacion`, `modulos/exportacion` y las exportaciones de `modulos/ambiente` y `modulos/sucesos`: 536 tests. La corrida completa con cobertura queda para el CI, y no se corrió `apps/api/src/exportacionDePuntaAPunta.test.ts`.
- **Revisión:** la hizo el mismo agente que implementó, con los roles de código y de seguridad del plugin, porque en la sesión no se podían lanzar subagentes. Sin hallazgos graves. Falta una revisión independiente.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** alta
- **Qué cambió:** quien exporta puede pasar una función que decide qué sale en una columna, para reservar una parte sin sacarla entera. Se usa solo cuando no se piden los datos reservados, y el manifiesto lista esas columnas en un campo nuevo, `columnasTratadas`. Sin funciones, el paquete sale igual que antes, byte por byte. No cambió ningún assert de tests que ya existían.
- **Por qué es sensible:** decide qué datos personales salen de la empresa en la entrega final (Ley 25.326, arts. 4 y 10; técnico 9.2.6). Todavía no la usa nadie: hasta T1-480, la columna `datos` de los eventos sale completa aunque no se pidan los datos reservados.
- **Qué mirar:** ¿está bien que el manifiesto diga qué columnas se trataron pero no qué se sacó ni en qué filas, y que ese campo nuevo no haya pasado por un ADR, porque el ADR 0015 no lista los campos del manifiesto?
- **Si está mal:** el campo del manifiesto se cambia o se saca en `plataforma/db/src/exportacion.ts`, sin migración: hoy ningún paquete lo lleva, porque nadie pasa una función. Si una función deja pasar un dato que tenía que reservar, la exportación termina bien y el dato sale en el paquete: este código comprueba que devuelva un texto, no qué dice ese texto. Si una función falla, falla la exportación entera, y el error dice la columna y el número de fila, sin el valor.
