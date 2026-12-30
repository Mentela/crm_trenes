---
id: T1-653
titulo: Base: comprobar una exportación con archivos de más de 2 GB
etapa: 1
modulo: plataforma/db
estado: hecha
depende: [T1-644]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`verificarExportacion` lee cada archivo entero en memoria. Con uno de más de 2 GB no puede, y a quien recibe el paquete le dice que el archivo falta. **Va antes de la primera exportación completa real.**

## Criterio de aceptación

Tests vistos en rojo antes, sin sumar archivos de más de 2 GB al CI.

- Lee cada archivo por trozos y calcula la misma huella que hoy.
- Distingue «falta» de «no se pudo leer», y de «la huella no coincide». Nunca da por bueno un archivo que no pudo leer.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-011; técnico 9.2.6

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- Pedida por la sesión de revisión en la PR #648, 2026-12-30.

### Qué se hizo (2026-12-30)

- **La lectura**: `verificarExportacion`, en `plataforma/db/src/exportacion.ts`, lee cada archivo de a 1 MB como mucho y calcula la misma huella SHA-256. Ya no hay un tamaño máximo.
- **El resultado** suma `ilegibles`, los archivos que están pero no se pudieron leer enteros. Aparece solo si hay alguno, y en ese caso `valida` es `false`. `alterados` y `faltantes` siguen igual.
- **«Falta»** es solo que el archivo no exista al abrirlo. Cualquier otro error lo deja en `ilegibles`: sin permiso, una carpeta con ese nombre, un error a mitad de la lectura o al cerrar. Antes todos decían «falta».
- **El manifiesto**: antes ya fallaba si faltaba, no se podía leer o estaba roto, así que nunca se dio por válido. Pero salía el error de Node, y con un JSON roto ese error citaba un trozo del texto. Ahora siempre es un `ErrorDeExportacion` que dice si falta, si no se pudo leer (con el código del sistema) o si está roto, sin citar nada. El de un archivo de otra carpeta ahora dice el número de tabla en lugar de la ruta.
- **Quién la usa**: hoy, solo tests de `plataforma/db`, `apps/worker`, ambiente y sucesos. Todos comparan el resultado entero, así que un archivo ilegible los haría fallar. No se tocó ningún otro módulo.

### Tests

`plataforma/db/src/verificacionDeExportacion.test.ts`, 17 tests sin base de datos. El archivo más grande pesa 3 MB; el de más de 2 GB se simula con el error que da Node al leerlo entero.

- **En rojo antes:** 16 de los 17. El otro, un cambio en el último byte, ya pasaba.
- **Errores a propósito:** cinco, uno por vez, y cada uno hizo fallar algún test: no contar los ilegibles, sumar a la huella bytes que no se leyeron, decir «falta» ante un error a mitad de la lectura, decirlo ante cualquier error al abrir y cortar en una lectura corta.
- **Ningún assert existente cambió.**

A mano, fuera de los tests, con un archivo disperso de 3 GB: el código anterior dijo que faltaba. El nuevo lo dio por válido en 3,3 s, sin que subiera la memoria del proceso (unos 98 MB).

### Verificación

Con Node 24, la base y MinIO: lint, límites y trazabilidad de todo el repo; tipos de `plataforma/db`, `apps/worker`, `apps/api`, ambiente y sucesos. Vitest en verde: todo `plataforma/db`, `apps/worker/src/exportacion`, los tests que usan la función en ambiente y sucesos (522 en total) y los de exportación, composición y arranque de `apps/api`. `pnpm verificar` entero queda para el CI. **No se hizo una revisión independiente**: solo la de quien lo escribió.

### Qué no cubre

- Quien recibe el paquete todavía no tiene un comando para comprobarlo: la función se llama desde código.
- Comprueba las tablas de una carpeta con su manifiesto. No mira archivos que sobren en la carpeta ni el manifiesto general, que escribe `apps/worker`.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** la comprobación de una exportación lee cada archivo por trozos. Antes, de uno de más de 2 GB decía que faltaba. Ahora distingue el que falta, el que cambió y el que no se pudo leer.
- **Por qué es sensible:** con esto se comprueba que la entrega del final de la concesión (técnico 9.2.6) está completa y sin cambios. Un error acá podría dar por bueno un archivo dañado, o rechazar uno sano.
- **Qué mirar:** antes de la primera entrega real, comprobar un paquete con un archivo de más de 2 GB. ¿Con qué va a comprobarlo quien lo reciba? Hoy no hay un comando para eso.
- **Si está mal:** se vuelve atrás `plataforma/db/src/exportacion.ts`, sin migración. No cambia la base ni los paquetes ya entregados, que se pueden comprobar con cualquier programa que calcule SHA-256.
