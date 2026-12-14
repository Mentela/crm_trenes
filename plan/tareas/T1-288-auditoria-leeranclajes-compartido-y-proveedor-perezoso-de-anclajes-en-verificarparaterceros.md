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

- **Puerto de lectura, sin `@crm/archivos`.** `leerAnclajes(fuente, opciones)` recibe un puerto (por ejemplo `FuenteDeAnclajes` con `listarVersiones()` y `leerVersion(clave, versionId)`) que el almacén de anclas de T1-287 cumple por forma; `plataforma/auditoria` no importa `@crm/archivos`. Devuelve los anclajes (`Anclaje[]`, con **todas** las huellas de todas las versiones) y el `LastModified` del servidor del más reciente.
- **Esquema estricto** (ADR 0021, punto 3): cada objeto es JSON con exactamente `{ secuencia, huella }`, `secuencia` entero seguro ≥ 0 y `huella` SHA-256 en hex en minúsculas (el `HUELLA` de `src/cadena.ts`). Otra propiedad, otro tipo o un JSON inválido lanzan un error propio de anclajes no disponibles.
- **Manipulación** (punto 1), con un error propio y nunca «íntegra»:
  - una **marca de borrado** bajo el prefijo lanza (503 en la ruta);
  - una clave cuya secuencia **no coincide** con la del contenido lanza (503);
  - una **segunda versión** de una clave se devuelve con **las dos huellas** (`indexarAnclajes` y `contraAnclajes`, `src/cadena.ts`, líneas 15 y 38): si difieren, la verificación da `anclaje-distinto`; además `leerAnclajes` lo informa para el log.
- **Al día** (punto 3): una función pura, por ejemplo `exigirAnclajesAlDia(lectura, ahora)`, lanza el error de anclajes no disponibles si la lista está vacía o si el último `LastModified` tiene más de **dos períodos** de anclaje. El período es una constante exportada (por ejemplo `PERIODO_DE_ANCLAJE_MS`, diario) que comparten el worker y la API. Cita: `// ADR 0020, punto 4: periodicidad fija que no depende del contenido.`
- **Proveedor perezoso en `verificarParaTerceros`** (punto 6): `OpcionesDeVerificacionParaTerceros` acepta `anclajes: () => Promise<Anclaje[]>` (la tarea decide si convive con la lista o la reemplaza en esta función; `verificarCadena` y `anclarCabeza` siguen con la lista). Se llama **después** de decidir el 403 (auditado, sin cambios) y el 422 (sin tocar la base, T1-256) y **antes** de registrar el intento de T1-269. Si lanza, `verificarParaTerceros` lanza un 503 `ErrorDeDominio` (código propio, por ejemplo `anclajes-no-disponibles`, sin detalle de la causa) **sin registro en la cadena y sin contar para el tope** (punto 5).
- **Caché negativa breve** (punto 6): un ayudante del paquete (por ejemplo `proveedorDeAnclajes(leer, { cacheNegativaMs })`) arma el proveedor con una caché de fallas de unos segundos (constante con su motivo: que una ráfaga de pedidos no golpee S3) y una caché positiva no mayor que el período de anclaje (R5).
- **Cadena ya anclada:** una función (por ejemplo `cadenaConRegistroDeAncla(db)`) dice si la cadena tiene ya algún registro de ancla de la opción C del ADR 0020 (`actor` `sistema:auditoria.ancla`, T1-277). La usa el worker para no anclar con la lista vacía una cadena ya anclada (ADR 0021, «Riesgos», «Primer anclaje»).
- Tests con `REQ-PLA-003` en el título, contra PostgreSQL real y con un doble del puerto: esquema estricto (propiedad extra, tipo, JSON inválido); marca de borrado, secuencia que no coincide, segunda versión con otra huella (la verificación da no íntegra, nunca `integra`); lista vacía y último anclaje viejo dan el error; con el proveedor que falla, un usuario sin el rol recibe 403 auditado y un `cnrt` con cuerpo inválido 422 **sin llamar al proveedor**, y un `cnrt` válido recibe el 503 sin registro nuevo en la cadena y sin que cuente para el tope (con fallas hasta pasar el tope, el siguiente pedido sigue en 503 y no en 429); la caché negativa no vuelve a llamar al puerto dentro de su plazo y sí después.
- Ningún test existente se afloja. Nada cambia fuera de `plataforma/auditoria`. `pnpm verificar` pasa.

## Fuentes

- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), Decisión, puntos 1, 3, 4, 5 y 6, y «Riesgos»; ADR 0020 (PR #299, rama `tarea/T1-277`), aceptado por delegación con la opción C (puntos 1 y 4); técnico 9.1.4, 9.2.5 y 10.2; REQ-PLA-003.
- Verificado contra `origin/desarrollo` (`56a085b`): `plataforma/auditoria/src/terceros.ts` (`OpcionesDeVerificacionParaTerceros`, línea 83; `verificarParaTerceros`, línea 183; `indexarAnclajes(opciones.anclajes ?? [])`, línea 199), `src/cadena.ts` (`indexarAnclajes`, línea 15; `contraAnclajes`, línea 38) y `src/verificar.ts` (`anclarCabeza`, línea 135).

## Notas

- Creada el 2026-12-14 por T1-257, por la decisión del ADR 0021.
- **Humana:** `plataforma/auditoria` es zona marcada (`docs/automatizacion.md`) y cambia lo que la CNRT recibe de la verificación (técnico 10.2). Depende de T1-277 (humana, bloqueada hasta integrar el ADR 0020): el registro de ancla que reconoce `cadenaConRegistroDeAncla` lo define esa tarea, y las dos tocan `src/verificar.ts`.
- No depende de T1-287: el puerto se define acá y el almacén lo cumple por forma; quien los junta es la composición (T1-290 y T1-257).
