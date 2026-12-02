---
id: T1-201
titulo: DB, prioridad alta: la exportación valida el nombre de cada tabla a exportar y no escribe fuera de la carpeta destino
etapa: 1
modulo: plataforma/db
estado: hecha
depende: [T1-183]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

**Prioridad alta.** Seguimiento de la revisión de la PR #208 (T1-183), aplicado por delegación de Lorenzo (sesión de revisión, 2026-12-01; `plan/decisiones.md`, «Aceptadas por delegación»).

En `plataforma/db/src/exportacion.ts` (revisado en `origin/tarea/T1-183`, `c6216cc`; integrado igual en `origin/desarrollo` con `5217303`), `leerCatalogo` valida el nombre con `IDENTIFICADOR` solo en las tablas legibles (líneas 359 a 363). Con `filtros`, `sinPermiso` queda vacío y una tabla ilegible entra en `aExportar` con cualquier nombre. Si un filtro nombra una tabla ilegible cuyo nombre no es exportable (por ejemplo, con `../`), la exportación abre `path.join(destino, archivo)` para escribir (lo trunca) y, al fallar la lectura, lo borra (`rm`): un archivo fuera de `destino` queda truncado o borrado. La revisión lo reprodujo. Hoy no hay camino HTTP que llegue con un filtro así, pero `@crm/db` lo expone a cualquier módulo.

## Criterio de aceptación

- Técnico 9.2.6: el nombre de cada tabla de `aExportar` se valida con `IDENTIFICADOR` antes de abrir ningún archivo, sea legible o no; uno no exportable da `ErrorDeExportacion` y no se crea, trunca ni borra nada. La exportación completa sin filtros sigue salteando las ilegibles con cualquier nombre y listándolas en `tablasSinPermiso` (T1-183).
- El comentario de las líneas 359 y 360 dice lo que hace el código: el nombre se controla en todo lo que se va a escribir, no solo en lo legible.
- Test con REQ-PLA-011 en el título: una tabla ilegible con nombre no exportable, nombrada por un filtro, da `ErrorDeExportacion`, y un archivo fuera de `destino` con ese nombre queda intacto (mismo contenido y presente). Los tests de T1-183 siguen pasando sin aflojarse.

## Fuentes

- Revisión de la PR #208 (T1-183), seguimiento de prioridad alta del 2026-12-01; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Técnico 9.2.6; REQ-PLA-011; T1-183.
- Código en `origin/desarrollo` (`7b73e71`, T1-183 integrada en `5217303`): `plataforma/db/src/exportacion.ts` (`exportarEsquema`, `leerCatalogo`, `validarFiltros`, `IDENTIFICADOR` en la línea 147).
- Revisión de la PR #210 (T1-196), 2026-12-02, punto 4 (bajo): la nota daba la #208 por abierta (`plan/decisiones.md`, fila «Orden de T1-201»).

## Notas

- Creada por T1-196 (2026-12-01). Humana porque `plataforma/db` lo es y dependía de T1-183 (humana).
- Ajustada por T1-202 (2026-12-02; revisión de la PR #210, punto 4): la PR #208 ya está integrada sin la corrección (T1-183, `5217303`), así que el arreglo no se hace en esa rama. **Va primera en la próxima tanda humana.** En `origin/desarrollo` (`7b73e71`) el problema sigue: `plataforma/db/src/exportacion.ts`, `sinPermiso` vacío con `filtros` (línea 252), `aExportar` (línea 253) y el control de `IDENTIFICADOR` solo en las legibles (líneas 359 a 363).
- Hecha (2026-12-02). En `plataforma/db/src/exportacion.ts` el control de `IDENTIFICADOR` salió de `leerCatalogo` (donde miraba solo las legibles) y pasó a `exportarEnFoto`, sobre cada tabla de `aExportar`, legible o no, antes de `validarFiltros`, del `mkdir` de `destino` y de abrir ningún archivo. El comentario nuevo dice lo que hace: el nombre se controla en todo lo que se va a escribir; lo que no se escribe (las ilegibles que saltea la exportación completa) no se controla. Efecto lateral buscado: una tabla legible reservada que queda fuera ya no hace fallar la exportación por su nombre, porque no se escribe.
- Test nuevo en `plataforma/db/src/lecturaDeExportacion.test.ts` («exportarEsquema con un filtro para una tabla ilegible con nombre no exportable…»): tabla `"../fuera"` de un dueño ajeno, ilegible para `crm_exportacion`, nombrada por un filtro; da `ErrorDeExportacion` y el archivo `fuera.csv` fuera de `destino` queda con su contenido. Antes del arreglo fallaba (la exportación abría el archivo y la lectura fallaba con un error de la base). Los tests de T1-183 pasan sin cambios (solo se actualizó el comentario que los precede, que decía «solo en lo que se va a leer»). El test también comprueba que no se crea la carpeta `destino`.
- REQ-PLA-011 sigue `en-curso`: su criterio (entrega completa con la cadena de auditoría verificable) es más amplio que esta tarea.
- Revisión: no había herramienta para lanzar subagentes en la sesión, así que la hizo el mismo agente, con los criterios de `revisor-codigo` y `revisor-seguridad`. Sin hallazgos críticos ni altos: el único lugar donde el nombre de una tabla entra en una ruta es `exportarTabla`, que recorre solo `aExportar`, e `IDENTIFICADOR` está anclado sin la bandera `m`.
