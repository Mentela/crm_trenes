---
id: T1-246
titulo: DB: la exportación crea el destino sin carrera entre lstat y mkdir y usa siempre la ruta ya resuelta
etapa: 1
modulo: plataforma/db
estado: lista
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
