---
id: T1-246
titulo: DB: la exportación crea el destino sin carrera entre lstat y mkdir y usa siempre la ruta ya resuelta
etapa: 1
modulo: plataforma/db
estado: hecha
depende: [T1-220]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Dos hallazgos bajos de la revisión de la PR #244 (T1-220), sesión del 2026-12-09, decididos por delegación de Lorenzo, sobre `plataforma/db/src/exportacion.ts` tal como queda en `origin/tarea/T1-220` (`b1194d4`):

1. **Carrera entre `lstat` y `mkdir` (TOCTOU).** `prepararDestino` (líneas 342 a 363) hace `lstat(path.resolve(destino))` (línea 346) y, si da `ENOENT`, `mkdir(destino, { recursive: true })` (línea 349). Con `recursive`, `mkdir` no falla si la carpeta ya existe: si entre las dos llamadas alguien crea en `destino` un enlace simbólico a una carpeta o una carpeta con archivos, la exportación sigue y escribe ahí, sin las comprobaciones que agregó T1-220 (destino nuevo o vacío, nunca un enlace; técnico 9.2.6).
2. **Rutas distintas para la misma carpeta.** `lstat` usa `path.resolve(destino)`, pero `readdir(destino)` (línea 360), `crearArchivo` (`open(path.join(destino, archivo), "wx", …)`, línea 371, llamada en las líneas 327 y 530) y el `rm` del camino de error de `exportarTabla` (línea 566) usan `destino` tal como llegó. Si es relativo y el directorio de trabajo cambia en el medio, lo que se comprobó y lo que se escribe pueden ser carpetas distintas.

## Criterio de aceptación

- `prepararDestino` resuelve `destino` una sola vez (`path.resolve`, sin barra final, como ya hace para `lstat`) y devuelve esa ruta; todo lo que sigue (`lstat`, `readdir`, la apertura de cada tabla y del manifiesto en `crearArchivo` y el `rm` del camino de error) usa la ruta resuelta, nunca `destino` tal como llegó.
- Si no existe: `mkdir(path.dirname(resuelto), { recursive: true })` para las carpetas intermedias y después `mkdir(resuelto)` **sin** `recursive`, que falla con `EEXIST` si algo apareció en el medio (carpeta, archivo o enlace). Ese `EEXIST` se traduce a `ErrorDeExportacion` (el destino apareció mientras se preparaba: tiene que ser una carpeta nueva o vacía), sin escribir nada. Si existe, siguen las comprobaciones de T1-220 (no es enlace, es carpeta, está vacía).
- Tests de integración en `plataforma/db/src/exportacion.test.ts`, con REQ-PLA-011 en el título, junto al `describe` de T1-220 («el paquete no se pisa ni sigue enlaces (T1-220)»):
  - un enlace simbólico a una carpeta, y una carpeta con un archivo, que aparecen en `destino` justo después del `lstat` que dio `ENOENT` (por ejemplo, con un `vi.mock` de `node:fs/promises` que deja pasar todo y crea el destino después de ese `lstat`): la exportación falla con `ErrorDeExportacion`, no escribe nada en la carpeta de afuera y no borra el enlace;
  - un destino nuevo con carpetas intermedias sigue funcionando y verifica (`verificarExportacion`);
  - `readdir`, cada `open` y el `rm` reciben la ruta absoluta ya resuelta (registrando los argumentos con el mismo mock), también con un `destino` relativo.
- Los tests de T1-201 y T1-220 siguen pasando sin cambios. Los llamadores (worker, sucesos y ambiente; Notas de T1-220) no cambian: ya pasan una carpeta nueva o de `mkdtemp`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #244 (T1-220), sesión del 2026-12-09: dos hallazgos bajos en `exportacion.ts`.
- Técnico 9.2.6 (exportación completa de los datos); REQ-PLA-011; criterio y Notas de T1-220.
- Verificado contra `origin/tarea/T1-220` (`b1194d4`): `plataforma/db/src/exportacion.ts` (`prepararDestino`, líneas 342 a 363; `crearArchivo`, líneas 369 a 378; llamadas en las líneas 282, 327 y 530; `rm` en la línea 566) y las Notas de `plan/tareas/T1-220-…md` (nombre del `describe` y llamadores).

## Notas

- Creada por T1-243 (2026-12-09). Ninguna tarea de `plan/tareas/` ni fila de `plan/decisiones.md` cubría la carrera ni la ruta resuelta (la fila «Archivos de la exportación sin seguir enlaces ni pisar lo que existe», 2026-12-02, es la de T1-220).
- Humana, como T1-220: cambia el camino que escribe la exportación completa con datos reservados (técnico 9.2.6), y depende de T1-220 (humana, PR #244 sin integrar; una automática no puede depender de una humana: ADR 0012, «Contexto», punto 1; T0-30, criterio 9).
- Plan (T1-246, 2026-12-10): (1) tests de integración en un `describe` nuevo de `plataforma/db/src/exportacion.test.ts`, junto al de T1-220, con un `vi.mock` de `node:fs/promises` que pasa todo al real, registra las rutas de `lstat`, `mkdir`, `readdir`, `open` y `rm`, y puede crear el destino justo después del `lstat` que dio `ENOENT`; (2) `prepararDestino` resuelve y devuelve la ruta; (3) `exportarTabla`, `crearArchivo` y el `rm` del camino de error usan esa ruta.
- Hecho: `prepararDestino` resuelve `destino` una sola vez (`path.resolve`, sin barra final) y devuelve esa ruta absoluta (`carpeta`), la única que usan `lstat`, `readdir`, cada `open` de `crearArchivo` (tablas y manifiesto) y el `rm` del camino de error de `exportarTabla`. Si no existe: `mkdir(path.dirname(carpeta), { recursive: true })` y después `mkdir(carpeta)` sin `recursive`; su `EEXIST` da `ErrorDeExportacion` («apareció mientras se preparaba»). Los mensajes de error siguen nombrando `destino` como lo pasó el llamador. Los llamadores no cambian.
- Tests (REQ-PLA-011, `describe` «el destino se crea sin carrera y con la ruta ya resuelta (T1-246)»): enlace a una carpeta y carpeta con un archivo que aparecen después del `lstat` (falla, no escribe afuera, el enlace sigue); destino nuevo con carpetas intermedias (los dos `mkdir` y `verificarExportacion`); destino relativo existente (`lstat`, `readdir` y los tres `open` con la ruta absoluta) y relativo nuevo con un error a mitad de la segunda tabla (`mkdir` y `rm` con la ruta absoluta). Los 32 tests anteriores del archivo (T1-201, T1-220) pasan sin cambios. Primero en rojo (fallaban los 5), después en verde.
- Verificación: `pnpm verificar` en verde (421 archivos, 4264 tests) con la base `crm_t1_246`.
- REQ-PLA-011 queda `en-curso`: esta tarea endurece la escritura del paquete y no completa el criterio del requisito (exportación completa con la cadena de auditoría verificable), que depende de otras tareas.
- Revisión: la sesión no tenía herramienta de subagentes; la revisión de `revision/SKILL.md` se hizo con los criterios de `revisor-codigo` y `revisor-seguridad` en esta misma sesión, sin hallazgos críticos ni altos. Riesgo residual fuera de este criterio (media, sin escenario dentro del CRM): después de controlar o crear `carpeta`, quien pueda escribir en su carpeta padre podría reemplazarla por un enlace antes de un `open`; `wx` no sigue un enlace en el último componente, pero sí en uno intermedio. Cerrarlo pediría crear los archivos relativos a un descriptor de la carpeta (`openat` con `O_NOFOLLOW`), que Node no expone; si se quiere, es otra tarea. Tampoco se controlan las carpetas intermedias que crea `mkdir(..., { recursive: true })`, como pide el criterio.
