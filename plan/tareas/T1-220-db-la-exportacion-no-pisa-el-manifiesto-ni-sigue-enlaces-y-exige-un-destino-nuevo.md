---
id: T1-220
titulo: DB: la exportación rechaza una tabla que pisa el manifiesto, no sigue enlaces ni trunca y exige un destino nuevo o vacío
etapa: 1
modulo: plataforma/db
estado: hecha
depende: [T1-201]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimientos bajos de la revisión de la PR #222 (T1-201, integrada), sesión del 2026-12-02, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», filas «Tabla cuyo archivo choca con el manifiesto» y «Archivos de la exportación sin seguir enlaces ni pisar lo que existe»). Todo en `plataforma/db/src/exportacion.ts` (`exportarEnFoto` y `exportarTabla`), que usan `exportarEsquema` y `exportarEsquemaCompleto`:

- **Bajo: una tabla `manifiesto` pisa el manifiesto.** El archivo de cada tabla es `<tabla>.<formato>` en `destino` y el manifiesto es `manifiesto.json` (`ARCHIVO_DE_MANIFIESTO`) en la misma carpeta. Una tabla llamada `manifiesto` exportada en JSON pasa el control de `IDENTIFICADOR` (T1-201) y escribe `manifiesto.json`; después el manifiesto lo reescribe y el paquete queda con un archivo de la tabla que no es la tabla y una huella que no verifica. La revisión lo reprodujo.
- **Bajo: la exportación sigue enlaces simbólicos y trunca lo que existe.** `exportarTabla` y el manifiesto abren con `open(..., "w")`, que sigue un enlace simbólico y trunca un archivo que ya está; `mkdir(destino, { recursive: true })` acepta una carpeta que ya tiene archivos. Si el `destino` tiene un archivo (o un enlace a uno de afuera) con el nombre de una tabla, se trunca; y el `rm(..., { force: true })` del camino de error de `exportarTabla` puede borrar un archivo que la exportación no creó.

## Criterio de aceptación

- Técnico 9.2.6: antes de crear, abrir o borrar ningún archivo (junto al control de `IDENTIFICADOR` de T1-201), una tabla de `aExportar` cuyo archivo coincide con `ARCHIVO_DE_MANIFIESTO` (hoy, `manifiesto` en formato `json`) da `ErrorDeExportacion` con un mensaje que nombra la tabla. No se crea, trunca ni borra nada. Si la tarea lo generaliza (por ejemplo, un conjunto de nombres reservados del paquete), lo documenta en el comentario y en `SPEC.md` de `@crm/db` si lo tiene. Lo que la exportación completa saltea (las tablas ilegibles que no se escriben) no se controla, como en T1-201.
- `destino` tiene que no existir o ser una carpeta vacía, y no un enlace simbólico (`lstat`); si no, `ErrorDeExportacion` sin escribir nada. Los llamadores de hoy ya cumplen: el worker exporta a `path.join(<mkdtemp>, "datos", esquema)` (`apps/worker/src/exportacion/exportacionCompleta.ts`, `exportarFoto`) y sucesos y ambiente a una carpeta de `mkdtemp` (`modulos/sucesos/src/http/exportacion.ts`, `enCarpetaTemporal`; `modulos/ambiente/src/http/pedidos.ts`). Si alguno no cumple al tomarla, la tarea no lo cambia (otro módulo): lo anota y abre la tarea de ese módulo.
- Cada archivo de una tabla y el manifiesto se abren con la bandera `"wx"` (crear, y fallar si ya existe, también si es un enlace simbólico), con el modo que ya usen o `0o600`. El `rm` del camino de error de `exportarTabla` solo corre si este llamado creó el archivo (con `"wx"` es así: si `open` falló, no hay nada que borrar).
- El comentario de cabecera de `exportacion.ts` dice las dos reglas con su cita (técnico 9.2.6).
- Tests con REQ-PLA-011 en el título, en `src/exportacion.test.ts` o `src/lecturaDeExportacion.test.ts`, contra PostgreSQL real: una tabla `manifiesto` en JSON da `ErrorDeExportacion` y no queda ningún archivo en `destino`; la misma tabla en CSV se exporta (`manifiesto.csv` no choca); un `destino` con un archivo da `ErrorDeExportacion` y el archivo queda con su contenido; un `destino` que es un enlace simbólico a otra carpeta da `ErrorDeExportacion` y esa carpeta queda igual; un enlace simbólico con el nombre de una tabla dentro de un `destino` que se llenó entre el control y la apertura (simulado con un `alLeerLote` o creando el enlace antes de la segunda tabla) hace fallar la apertura y el archivo de afuera queda intacto. Los tests de T1-56, T1-127, T1-183 y T1-201 siguen pasando sin aflojarse.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #222 (T1-201), sesión del 2026-12-02: dos seguimientos bajos (el primero, reproducido).
- Técnico 9.2.6; REQ-PLA-011; ADR 0015 (exportación completa); T1-56, T1-183 y T1-201.
- Verificado contra `origin/desarrollo` (`f24d31d`): `plataforma/db/src/exportacion.ts` (`ARCHIVO_DE_MANIFIESTO`, línea 145; control de `IDENTIFICADOR` sobre `aExportar`, líneas 254 a 262; `mkdir(destino, { recursive: true })`, línea 265; `open(path.join(destino, ARCHIVO_DE_MANIFIESTO), "w")`, línea 310; en `exportarTabla`, `const archivo = \`${tabla.nombre}.${formato}\``, `open(path.join(destino, archivo), "w")`, línea 468, y `rm(path.join(destino, archivo), { force: true })`, línea 504). Ninguna migración del repo crea hoy una tabla `manifiesto` (búsqueda en `**/*.sql`).

## Notas

- Creada por T1-219 (2026-12-02). Humana: cambia la exportación completa de los datos de la concesión (técnico 9.2.6), como T1-183 y T1-201, y el camino que escribe los archivos del paquete con datos reservados. Ninguna automática depende de ella.
- La exportación de sucesos escribe después `contenidos_de_documentos.json` y reescribe `manifiesto.json` en el mismo `destino` (`modulos/sucesos/src/aplicacion/exportacion.ts`, `escribirContenidos` y `escribirManifiesto`): no lo cambia esta tarea (otro módulo). Si una tabla de sucesos pudiera chocar con esos nombres, es un seguimiento de `modulos/sucesos`.
- Hecha (2026-12-09). Plan: (1) tests rojos en `plataforma/db/src/exportacion.test.ts` (describe «el paquete no se pisa ni sigue enlaces (T1-220)», esquemas de prueba `paquete` y `enlaces`); (2) código mínimo en `exportacion.ts`; (3) refactor y revisión.
- `exportacion.ts`: junto al control de `IDENTIFICADOR`, una tabla de `aExportar` cuyo archivo (`archivoDeTabla`) es `ARCHIVO_DE_MANIFIESTO` da `ErrorDeExportacion` nombrando `esquema.tabla`, antes de tocar el disco. No se generalizó a un conjunto de nombres reservados: el paquete de @crm/db solo escribe el manifiesto, y `@crm/db` no tiene `SPEC.md`. `prepararDestino` reemplaza `mkdir(destino, { recursive: true })`: `lstat` sobre `path.resolve(destino)` (sin la barra final, que haría seguir el enlace); si no existe, se crea con las carpetas intermedias; si es un enlace, no es una carpeta o no está vacía, `ErrorDeExportacion`. `crearArchivo` abre cada tabla y el manifiesto con `"wx"` y modo `0o600`, y traduce `EEXIST` a `ErrorDeExportacion`; el `rm` del camino de error de `exportarTabla` solo corre si la apertura tuvo éxito. El comentario de cabecera dice las dos reglas (técnico 9.2.6).
- Tests (REQ-PLA-011, PostgreSQL real): `manifiesto` en JSON falla sin dejar archivos (exportación completa y filtrada); en CSV se exporta y verifica; un destino con un archivo, un destino que es un archivo y un destino que es un enlace (también con barra final) fallan sin cambiar nada; un destino nuevo con carpetas intermedias funciona; un enlace con el nombre de la segunda tabla, creado mientras se lee la primera, hace fallar la apertura, el archivo de afuera queda intacto y el enlace no se borra; un `manifiesto.json` que aparece durante la exportación no se pisa.
- Llamadores verificados: el worker (`path.join(<mkdtemp>, "datos", esquema)`, no existe), sucesos y ambiente (`mkdtemp`, vacía) ya cumplen; no hizo falta tocar otro módulo. Un intento que falla a mitad deja en `destino` los archivos de las tablas ya escritas (como antes); reintentar exige otra carpeta.
- Revisión: esta sesión no tenía herramienta de subagentes, así que la revisión de `revision/SKILL.md` se hizo en el mismo contexto con los roles de revisor de código y de seguridad. Hallazgo corregido: `lstat` con barra final seguía el enlace (se agregó el test). Sin hallazgos críticos ni altos pendientes.
- `pnpm verificar` en verde (416 archivos, 4175 tests). REQ-PLA-011 sigue `en-curso`: quedan abiertas T1-61, T1-184, T1-192, T1-221 y T1-222.
