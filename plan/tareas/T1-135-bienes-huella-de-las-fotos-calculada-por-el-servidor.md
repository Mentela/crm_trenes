---
id: T1-135
titulo: Bienes: las fotos de las observaciones se guardan en el almacén con la huella calculada por el servidor
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-133]
requisitos: []
requiere_humano: true
---

## Objetivo

Hoy las fotos de una observación (REQ-BIE-005) son solo metadatos: el cliente manda `huella`, `nombre`, `autor` y `capturadaEn`, y `guardarFotos` (`src/aplicacion/observaciones.ts`) guarda la huella que vino, sin el archivo. La huella no prueba nada si la elige el cliente. Esta tarea recibe el contenido de la foto, la sube al almacén con bloqueo (`@crm/archivos`) y guarda la huella que calcula el servidor. Sale de T1-133 (ver `plan/decisiones.md`). Es humana porque cambia la evidencia de las observaciones que caducan con el informe conjunto (contrato 6.1.5 y 6.3.5) y porque depende de T1-133, que es humana.

## Criterio de aceptación

- `modulos/bienes/package.json` suma `@crm/archivos` (como `modulos/ambiente`). `DependenciasDeBienes` (`src/aplicacion/bienes.ts`) y `crearPluginDeBienes` (`src/http/index.ts`) aceptan `almacen?: Almacen` opcional. Sin almacén, el alta de una observación con fotos y `POST /bienes/observaciones/:id/fotos` responden 503 `almacen-no-configurado` (mismo criterio que `almacenDe` de `modulos/sucesos/src/aplicacion/evidencias.ts`); una observación sin fotos se sigue registrando.
- Cada foto llega con su contenido (base64 en el JSON, como las evidencias de sucesos) y su tipo. Se valida con `validarArchivo` de `@crm/archivos` (solo `image/jpeg` e `image/png`, firma del formato y tamaño máximo). Se sube con `almacen.subir` antes de la transacción, con una clave por empresa, observación y foto, y se guardan `archivo_clave`, `archivo_version` y la `huella` que devuelve el almacén (migración nueva en `bienes.fotos_de_observacion`).
- La huella que mande el cliente es opcional. Si viene y no coincide con la calculada, 422 `huella-no-coincide` y no se guarda nada. La regla de «sin repetir una foto» (`validarFotos`) compara con la huella calculada.
- El `bodyLimit` de las dos rutas sale de `tamanoMaximo` del almacén (base64 ocupa 4/3, más un margen) y hay un tope de fotos por pedido y por observación (422 al pasarlo): el almacén es COMPLIANCE y no se vacía.
- Tests contra PostgreSQL y MinIO reales (`prepararEntorno` con almacén, como en sucesos): la huella guardada es el SHA-256 del contenido subido; una huella del cliente distinta da 422; un PDF o un ejecutable con tipo `image/jpeg` da 422; sin almacén, 503. Los tests de `src/http/observaciones.test.ts` que hoy mandan solo la huella se adaptan al contenido sin aflojar lo que prueban.
- La API real recién guarda fotos cuando T1-136 (`apps/api`) le pase el almacén al plugin; hasta entonces, 503 (queda en Notas).

## Fuentes

- Revisión de la PR #146 (T1-76) y de la PR #153 (T1-128), 2026-11-30.
- REQ-BIE-005; contrato 6.1.3, 6.1.5 y 6.3.5; ADR 0009 §2 (puertos inyectados desde el punto de composición).
- `plataforma/archivos/src/almacen.ts` (`subir` calcula la huella SHA-256 y la guarda como metadato) y `src/validacion.ts` (`TIPOS`, `validarArchivo`, `huellaSha256`).

## Notas

- Creada por T1-128 (2026-11-30), al sacar de T1-133 el criterio de la huella calculada por el servidor.
- No hace falta tocar `plataforma/archivos`: ya acepta `image/jpeg` e `image/png` y calcula la huella al subir.
