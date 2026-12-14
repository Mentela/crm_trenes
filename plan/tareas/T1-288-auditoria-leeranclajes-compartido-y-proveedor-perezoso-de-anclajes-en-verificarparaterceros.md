---
id: T1-288
titulo: Auditoría: leerAnclajes() compartido con detección de manipulación y proveedor perezoso de anclajes en verificarParaTerceros
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-277]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Parte de `plataforma/auditoria` del [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), aceptado por delegación de Lorenzo el 2026-12-14 («A con enmiendas», revisión de la PR #301, T1-257). Los anclajes publicados en el almacén de anclas los leen la API (verificación para terceros, T1-257) y el worker (antes de `anclarCabeza()`, T1-290) con **una sola** función, `leerAnclajes()`, que decide qué es manipulación. Y `verificarParaTerceros` (`src/terceros.ts`, línea 183) recibe los anclajes con un proveedor perezoso, para no leer el almacén antes del 403 y el 422.

## Criterio de aceptación

- **Puerto de lectura, sin `@crm/archivos`.** `leerAnclajes(fuente, opciones)` recibe un puerto (por ejemplo `FuenteDeAnclajes` con `listarVersiones()` y `leerVersion(clave, versionId)`) que el almacén de anclas de T1-287 cumple por forma; `plataforma/auditoria` no importa `@crm/archivos`. Devuelve los anclajes (`Anclaje[]`, uno por clave: una clave con más de una versión es manipulación, ver abajo) y el `LastModified` del servidor del más reciente.
- **Esquema estricto** (ADR 0021, punto 3): cada objeto es JSON con exactamente `{ secuencia, huella }`, `secuencia` entero seguro ≥ 0 **igual a la de la clave** (`auditoria/anclas/<secuencia>.json`) y `huella` de 64 caracteres hex en minúsculas, SHA-256 (el `HUELLA` de `src/cadena.ts`, línea 9). Otra propiedad, otro tipo o un JSON inválido lanzan un error propio de anclajes no disponibles. Hoy un anclaje mal formado llega a `indexarAnclajes` (`src/cadena.ts`, líneas 15 a 24), que lanza un `Error` sin código y la API respondería 500: tiene que ser el **503 de anclajes no disponibles**, nunca un 500 (lo valida `leerAnclajes()` antes de armar la lista).
- **Manipulación** (punto 1), con un error propio y nunca «íntegra»:
  - una **marca de borrado** bajo el prefijo lanza (503 en la ruta);
  - una clave cuya secuencia **no coincide** con la del contenido lanza (503);
  - una **segunda versión** de una clave lanza (503), **con la huella que sea**: si repite la de la primera, pasar las dos huellas no la delata (`contraAnclajes`, `src/cadena.ts`, línea 38, acepta cuando coinciden todas) y su `LastModified` reciente taparía la antigüedad del punto 3. El `LastModified` de una clave con dos versiones no se usa para nada (ADR 0021, punto 1, ajuste de la revisión de la PR #301).
- **Al día** (punto 3): una función pura, por ejemplo `exigirAnclajesAlDia(lectura, ahora)`, lanza el error de anclajes no disponibles si la lista está vacía o si el último `LastModified` tiene más de **dos períodos** de anclaje. El período es una constante exportada (por ejemplo `PERIODO_DE_ANCLAJE_MS`, diario) que comparten el worker y la API. Cita: `// ADR 0020, punto 4: periodicidad fija que no depende del contenido.`
- **Proveedor perezoso en `verificarParaTerceros`** (punto 6): `OpcionesDeVerificacionParaTerceros` acepta `anclajes: () => Promise<Anclaje[]>` (la tarea decide si convive con la lista o la reemplaza en esta función; `verificarCadena` y `anclarCabeza` siguen con la lista). Se llama **antes** de la cola del usuario, del turno y de la transacción del tope (`src/terceros.ts`, desde la línea 222), y **solo** si el usuario tiene el rol y el cuerpo ya validó: sin el rol no se llama y el pedido sigue al 429 o al 403 auditado como hoy; con el rol, el 422 sale antes (sin tocar la base, T1-256). **Nunca** dentro de la transacción con el candado por actor (haría E/S a S3 con una conexión y el candado tomados) ni partiendo esa transacción (ADR 0021, punto 6). Un `cnrt` que pasó el tope recibe 503 mientras el almacén falla y 429 cuando responde. Si lanza, `verificarParaTerceros` lanza un 503 `ErrorDeDominio` (código propio, por ejemplo `anclajes-no-disponibles`, sin detalle de la causa) **sin registro en la cadena y sin contar para el tope** (punto 5).
- **Caché negativa breve** (punto 6): un ayudante del paquete (por ejemplo `proveedorDeAnclajes(leer, { cacheNegativaMs })`) arma el proveedor con una caché de fallas de unos segundos (constante con su motivo: que una ráfaga de pedidos no golpee S3) y una caché positiva no mayor que el período de anclaje (R5). La caché positiva **se descarta** ante cualquier error de lectura; no depende de la fecha de la cabeza, porque la frescura la cubre `exigirAnclajesAlDia` (último anclaje a más de dos períodos da el 503, punto 3), así que el proveedor no lee la base (ADR 0021, punto 6).
- **Registro de ancla más antiguo:** una función (por ejemplo `primerRegistroDeAncla(db)`) devuelve el `{ secuencia, huella }` del registro de ancla de menor secuencia de la opción C del ADR 0020 (`actor` `sistema:auditoria.ancla`, T1-277), o `null` si la cadena no tiene ninguno. La usa el worker con la lista vacía: sin registro de ancla, ancla; con uno, verifica la cadena y vuelve a publicar ese (ADR 0021, punto 4, «Con la lista vacía»).
- Tests con `REQ-PLA-003` en el título, contra PostgreSQL real y con un doble del puerto: esquema estricto (propiedad extra, tipo, JSON inválido, secuencia distinta de la de la clave, huella que no tiene 64 hex), y en todos los casos `verificarParaTerceros` lanza el 503 de anclajes no disponibles y no un error sin código; marca de borrado, secuencia que no coincide, segunda versión con otra huella y **segunda versión con la misma huella** (las dos lanzan el error de anclajes no disponibles; nunca `integra`), y una segunda versión reciente sobre un anclaje viejo no hace pasar `exigirAnclajesAlDia`; lista vacía y último anclaje viejo dan el error; con el proveedor que falla, un usuario sin el rol recibe 403 auditado y un `cnrt` con cuerpo inválido 422 **sin llamar al proveedor**, y un `cnrt` válido recibe el 503 sin registro nuevo en la cadena y sin que cuente para el tope (con fallas hasta pasar el tope, el siguiente pedido sigue en 503 y no en 429); **orden 429 frente a 503**: un `cnrt` que ya pasó el tope recibe 503 sin registro nuevo si el proveedor falla y 429 si responde, y un usuario sin el rol que pasó el tope recibe 429 sin llamar al proveedor; el proveedor se llama sin ninguna conexión tomada (un doble que cuenta las conexiones del pool al ser llamado); la caché negativa no vuelve a llamar al puerto dentro de su plazo y sí después; la caché positiva vuelve a leer tras un error y al vencer su plazo, y el proveedor no toma ninguna conexión de la base.
- Ningún test existente se afloja. Nada cambia fuera de `plataforma/auditoria`. `pnpm verificar` pasa.

## Fuentes

- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), Decisión, puntos 1, 3, 4, 5 y 6, y «Riesgos»; ADR 0020 (PR #299, rama `tarea/T1-277`), aceptado por delegación con la opción C (puntos 1 y 4); técnico 9.1.4, 9.2.5 y 10.2; REQ-PLA-003.
- Verificado contra `origin/desarrollo` (`56a085b`): `plataforma/auditoria/src/terceros.ts` (`OpcionesDeVerificacionParaTerceros`, línea 83; `verificarParaTerceros`, línea 183; `indexarAnclajes(opciones.anclajes ?? [])`, línea 199), `src/cadena.ts` (`HUELLA`, línea 9; `indexarAnclajes`, líneas 15 a 24, que lanza un `Error` sin código; `contraAnclajes`, líneas 38 a 41) y `src/verificar.ts` (`anclarCabeza`, línea 135).

## Notas

- Creada el 2026-12-14 por T1-257, por la decisión del ADR 0021.
- **Humana:** `plataforma/auditoria` es zona marcada (`docs/automatizacion.md`) y cambia lo que la CNRT recibe de la verificación (técnico 10.2). Depende de T1-277 (humana, bloqueada hasta integrar el ADR 0020): el registro de ancla que reconoce `primerRegistroDeAncla` lo define esa tarea, y las dos tocan `src/verificar.ts`.
- [T1-291](T1-291-auditoria-secuencia-del-ultimo-anclaje-contrastado-en-el-resultado-para-terceros.md) (opcional, humana) depende de esta: suma al resultado la secuencia del último anclaje contrastado.
- No depende de T1-287: el puerto se define acá y el almacén lo cumple por forma; quien los junta es la composición (T1-290 y T1-257).
