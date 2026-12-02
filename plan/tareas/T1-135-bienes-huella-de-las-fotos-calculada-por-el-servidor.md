---
id: T1-135
titulo: Bienes: las fotos de las observaciones se guardan en el almacén con la huella calculada por el servidor
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-133]
requisitos: []
requiere_humano: true
---

## Objetivo

Hoy las fotos de una observación (REQ-BIE-005) son solo metadatos: el cliente manda `huella`, `nombre`, `autor` y `capturadaEn`, y `guardarFotos` (`src/aplicacion/observaciones.ts`) guarda la huella que vino, sin el archivo. La huella no prueba nada si la elige el cliente. Esta tarea recibe el contenido de la foto, la sube al almacén con bloqueo (`@crm/archivos`) y guarda la huella que calcula el servidor. Sale de T1-133 (ver `plan/decisiones.md`). Es humana porque cambia la evidencia de las observaciones que caducan con el informe conjunto (contrato 6.1.5 y 6.3.5) y porque depende de T1-133, que es humana.

## Criterio de aceptación

- `modulos/bienes/package.json` suma `@crm/archivos` (como `modulos/ambiente`). `DependenciasDeBienes` (`src/aplicacion/bienes.ts`) y `crearPluginDeBienes` (`src/http/index.ts`) aceptan `almacen?: Almacen` opcional. Sin almacén, el alta de una observación con fotos y `POST /bienes/observaciones/:id/fotos` responden 503 `almacen-no-configurado` (mismo criterio que `almacenDe` de `modulos/sucesos/src/aplicacion/evidencias.ts`); una observación sin fotos se sigue registrando.
- Cada foto llega con su contenido (base64 en el JSON, como las evidencias de sucesos) y su tipo. Se valida con `validarArchivo` de `@crm/archivos` (solo `image/jpeg` e `image/png`, firma del formato y tamaño máximo `tamanoMaximoDeArchivo`, ver abajo) y se calcula su huella con `huellaSha256` antes de tocar la base o el almacén.
- La huella que mande el cliente es opcional. Si viene y no coincide con la calculada, 422 `huella-no-coincide` y no se registra ni se sube nada. La regla de «sin repetir una foto» (`validarFotos`) compara con la huella calculada.
- **Orden de la carga: primero la base, después el almacén.** El almacén es COMPLIANCE y lo que se sube no se puede borrar, así que nada llega a él sin autorización y sin rastro:
  1. En una transacción se autoriza (permiso, observación de la empresa del usuario, todavía abierta a fotos, topes) y se **registra la intención de carga** de cada foto: fila en `bienes.fotos_de_observacion` (migración nueva: `archivo_clave`, `archivo_version`, `estado` `pendiente` o `guardada`) con la clave por empresa, observación y foto, el tipo, el tamaño y la huella calculada, y se audita.
  2. Recién después se sube con `almacen.subir` a esa clave.
  3. En otra transacción se completa la fila con `archivo_version` y la `huella` que devuelve el almacén (si no coincide con la calculada, error y la fila queda `pendiente`), pasa a `guardada`, se audita y se publica el evento (outbox).
  - Si la subida falla, la intención queda `pendiente` para conciliar (no se borra: un archivo que haya llegado al almacén se encuentra por su clave) y la respuesta es un error 5xx con su código. Una foto `pendiente` no cuenta como foto de la observación ni sale en sus lecturas, pero sí cuenta para el tope de fotos. La conciliación de las pendientes (reintentar o marcar fallida) queda en Notas como seguimiento.
- El `bodyLimit` de las dos rutas se calcula con `tamanoMaximoDeArchivo` (en bytes), una opción nueva y opcional de `DependenciasDeBienes` y de `crearPluginDeBienes`, igual que en sucesos (T1-129): base64 ocupa 4/3, más un margen. El puerto `Almacen` de `@crm/archivos` no expone `tamanoMaximo` y no se cambia; la API le pasa el valor desde `configuracion.archivos.tamanoMaximo` en T1-136. Sin la opción, 50 MiB, el valor por omisión de `ARCHIVOS_TAMANO_MAXIMO_MB` (`plataforma/archivos/src/configuracion.ts`). Hay un tope de fotos por pedido y por observación (422 al pasarlo): el almacén es COMPLIANCE y no se vacía.
- Tests contra PostgreSQL y MinIO reales (`prepararEntorno` con almacén, como en sucesos): la huella guardada es el SHA-256 del contenido subido; una huella del cliente distinta da 422; un PDF o un ejecutable con tipo `image/jpeg` da 422; sin almacén, 503; con un almacén de prueba cuya `subir` falla, la foto queda `pendiente`, sin huella del almacén, y no sale en la observación; un pedido sin permiso o sobre una observación de otra empresa no llama a `subir` (el almacén de prueba no recibe nada); con `tamanoMaximoDeArchivo` inyectado bajo, un cuerpo por encima da 413. Los tests de `src/http/observaciones.test.ts` que hoy mandan solo la huella se adaptan al contenido sin aflojar lo que prueban.
- La API real recién guarda fotos cuando T1-136 (`apps/api`) le pase el almacén al plugin; hasta entonces, 503 (queda en Notas).

## Fuentes

- Revisión de la PR #146 (T1-76) y de la PR #153 (T1-128), 2026-11-30.
- REQ-BIE-005; contrato 6.1.3, 6.1.5 y 6.3.5; ADR 0009 §2 (puertos inyectados desde el punto de composición).
- `plataforma/archivos/src/almacen.ts` (`subir` calcula la huella SHA-256 y la guarda como metadato) y `src/validacion.ts` (`TIPOS`, `validarArchivo`, `huellaSha256`).

## Notas

- Creada por T1-128 (2026-11-30), al sacar de T1-133 el criterio de la huella calculada por el servidor.
- No hace falta tocar `plataforma/archivos`: ya acepta `image/jpeg` e `image/png` y calcula la huella al subir.
- Ajustada por T1-150 (2026-12-01): el `bodyLimit` sale de la configuración del módulo (`tamanoMaximoDeArchivo`), porque el puerto `Almacen` no expone `tamanoMaximo`; y la carga registra la intención en la base antes de subir al almacén COMPLIANCE.
- Seguimiento: conciliar las fotos `pendiente` (reintento o marca de fallida, tarea programada del worker). Lo abre el orquestador cuando esta tarea se integre.
- Hecha (2026-12-02). Plan seguido: migración 0008 → dominio (topes) → `aplicacion/fotos.ts` (validar, huella, subir) → tres pasos en `aplicacion/observaciones.ts` → rutas y esquemas → tests contra PostgreSQL y MinIO reales.
  - `@crm/archivos` en `package.json`; `DependenciasDeBienes` suma `almacen?` y `tamanoMaximoDeArchivo?` (y con eso `crearPluginDeBienes`). Sin almacén, el alta con fotos y `POST /bienes/observaciones/:id/fotos` dan 503 `almacen-no-configurado`; sin fotos se sigue registrando.
  - Cada foto trae `contenido` (base64 estricto) y `tipo`; `validarArchivo` (solo JPEG o PNG, firma y tamaño) y `huellaSha256` antes de tocar la base o el almacén. Las faltas del archivo van al 422 `observacion-invalida` con `fotos/<i>/contenido` o `fotos/<i>/tipo` (`validarArchivo` usaría 415/413; el criterio pide 422). La huella del cliente es opcional: distinta, 422 `huella-no-coincide` sin registrar ni subir.
  - Migración `0008-archivo-de-las-fotos.sql`: `archivo_clave` (única), `archivo_version`, `tipo`, `tamano`, `estado` (`pendiente`/`guardada`). Triggers: una foto nace `pendiente` con su archivo y sin versión, y su único cambio es pasar a `guardada` con la versión (reemplaza a `constancia_inmutable` en esa tabla; `crm_app` recibe `update`, acotado por el trigger). Las fotos de antes (solo metadatos) quedan `guardada` sin archivo.
  - Carga en tres pasos: tx1 autoriza, controla topes y duplicados (contando pendientes), registra la intención con la clave `bienes/<empresa>/observaciones/<obs>/fotos/<fob>.<ext>` y audita (`crear` en el alta, que publica `observacion-registrada` sin fotos; `registrar-carga-de-fotos` al sumar); se sube; tx2 vuelve a autorizar (si el informe se cerró mientras subía, la foto queda pendiente), completa la versión, audita `guardar-fotos` y publica `observacion-ampliada` con las fotos guardadas. Si la subida falla o el almacén devuelve otra huella, 502 `foto-no-subida` / `huella-del-almacen-no-coincide` y la intención queda `pendiente`.
  - Topes: 10 fotos por pedido y 50 por observación (contando pendientes), 422. `bodyLimit` = ⌈tamaño/3⌉·4 + 64 KiB (50 MiB por omisión): el cuerpo entero admite un archivo del tamaño máximo, así que las fotos de un pedido suman juntas hasta ese tamaño.
  - Tests: `http/observaciones.test.ts` (adaptados al contenido; más huella = SHA-256 de lo leído de MinIO, huella distinta, PDF/ejecutable como JPEG, sin almacén, subida que falla, topes, sin permiso u otra empresa sin llamar a `subir`, 413 con el tamaño inyectado), `db/migraciones.test.ts` (triggers de la 0008), `dominio/observacion.test.ts` (topes y faltas del archivo). `http/informesConjuntos.test.ts`: la observación del escenario va sin fotos (ese entorno no tiene almacén; las fotos las prueba `observaciones.test.ts`).
  - La API real recién guarda fotos cuando T1-136 (`apps/api`) le pase el almacén y `tamanoMaximoDeArchivo` al plugin; hasta entonces, 503.
  - Seguimiento: conciliar las fotos `pendiente` (índice parcial `fotos_de_observacion_pendientes`). A considerar: límite de frecuencia de cargas por usuario, como T1-129 en sucesos.
  - Revisión: la sesión no tenía herramienta de subagentes; la revisión con los roles `revisor-codigo` y `revisor-seguridad` la hizo el mismo agente sobre el diff (ver la PR).
- Corregido en la revisión de la PR #213 (2026-12-02): una pendiente cuyo archivo no llegó al almacén bloqueaba para siempre esa foto en la observación. La 0008 suma el estado `fallida` (transición `pendiente` → `fallida` sin versión en `foto_se_guarda`, constraint `fallida_sin_version`) y `una_foto_por_huella` pasa a índice único parcial (`where estado <> 'fallida'`); `huellasDeLaObservacion` ignora las fallidas (no cuentan para el tope ni para no repetir). La conciliación (seguimiento) tiene ahora por dónde destrabarla. Además, en el alta el error de la carga (`CargaDeFotosIncompleta`) nombra la observación ya registrada (header `Location` y detalle) para no repetir el alta. Tests en `db/migraciones.test.ts` y `http/observaciones.test.ts`. Queda para el seguimiento: reusar la intención `pendiente` al reenviar la misma foto (hoy 422, lo fija el test de la subida que falla).
- Seguimientos de la revisión de la PR #213 abiertos por T1-203 (2026-12-02): reintento de la pendiente, errores del alta, test del informe cerrado y tope de observaciones por bien en T1-204; `Almacen.consultar` en T1-205; conciliación de las pendientes en T1-206 (caso de uso y tarea en `@crm/bienes/worker`) y T1-207 (registro en `apps/worker`). El límite de frecuencia queda en `plan/decisiones.md`, «Pendientes de revisar».
