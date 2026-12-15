---
id: T1-308
titulo: Auditoría: el proveedor de anclajes no queda envenenado, la verificación para terceros no se puede llamar sin el control de anclajes y el esquema de un anclaje es estricto de verdad
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-288]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #315 (T1-288, `origin/tarea/T1-288`, `672c954`), sesión de revisión del 2026-12-15, y de su revisión independiente. T1-288 suma `plataforma/auditoria/src/anclajes.ts` (`leerAnclajes`, `validarContenido`, `anclajesAlDia`, `proveedorDeAnclajes`) y el proveedor perezoso en `verificarParaTerceros` (`src/terceros.ts`, `OpcionesDeVerificacionParaTerceros.anclajes`). Quedaron un medio y dos bajos:

1. **Medio (sube de bajo en la sesión de revisión): envenenamiento de la caché.** En `proveedorDeAnclajes`, la lectura corre en una función `async` que se invoca en el acto y recién después se guarda en `enCurso` (`enCurso = esta`). Si `leer()` lanza **de forma síncrona** (antes de devolver una promesa), el `catch` y el `finally` (`enCurso = null`) corren dentro de esa invocación, **antes** de `enCurso = esta`: `enCurso` queda con la promesa rechazada para siempre. Vencida la caché negativa, cada llamada devuelve esa misma rechazada sin volver a leer: la ruta para terceros queda en 503 hasta reiniciar el proceso.
2. **Bajo, seguridad (ADR 0021, punto 3).** `OpcionesDeVerificacionParaTerceros.anclajes` acepta el proveedor **o** una lista fija **o** nada. Con una lista fija o sin la opción, `verificarParaTerceros` no aplica `anclajesAlDia` (ni la lista vacía ni la antigüedad) y responde `integra` sin contraste: una composición que se equivoque (o una que pase `[]`) le diría «íntegra» a la CNRT sin anclajes al día. El JSDoc dice que la lista fija es «la forma de los tests, no la de la ruta para terceros», pero nada lo impide.
3. **Bajo (nit de la #315 que la sesión de revisión pasa a tarea): el esquema estricto no es estricto.** `validarContenido` parsea con `JSON.parse` y mira el valor: acepta `-0` (`Number.isSafeInteger(-0)` y `-0 < 0` es falso), `7.0` y `7e0` (dan `7`) y claves repetidas (`{"secuencia":7,"secuencia":7,"huella":…}`: `JSON.parse` se queda con la última). Son objetos que `publicar` de `@crm/archivos` nunca escribe (`JSON.stringify({ secuencia, huella })`) y que el ADR 0021, punto 3, trata como fuera de esquema.

## Criterio de aceptación

- **Proveedor que no se envenena (medio).** La lectura arranca de forma que un `leer()` que lanza síncrono se trate igual que uno que rechaza: por ejemplo `const esta = Promise.resolve().then(leer).then(…, …).finally(…)`, o asignar `enCurso` antes de que pueda correr el `finally`. Después de una falla síncrona, dentro de `cacheNegativaMs` se relanza la misma falla sin volver a llamar a `leer`, y vencida la caché negativa se vuelve a leer. Test con `REQ-PLA-003` en el título: un `leer` que lanza síncrono en la primera llamada y responde en la segunda; con el `reloj` del proveedor avanzado más que `cacheNegativaMs`, la llamada siguiente devuelve la lectura buena y `leer` se llamó dos veces. El test falla con el código de la #315 (se anota en la PR).
- **Sin forma pública de saltear el control (bajo 2).** Lo que exporta `@crm/auditoria` (`src/index.ts`, que hoy reexporta todo `terceros.ts` con `export *`) no permite llamar a la verificación para terceros sin el proveedor:
  - el tipo de `OpcionesDeVerificacionParaTerceros.anclajes` es **solo** el proveedor (`() => Promise<LecturaDeAnclajes>`) y es **obligatorio**;
  - **guarda en tiempo de ejecución:** si `opciones.anclajes` no es una función (una lista, `undefined`), `verificarParaTerceros` lanza un `Error` de programación (no un `ErrorDeDominio`: es un 500 de la composición, no una respuesta al pedido) **antes** de cualquier sentencia en la base, sin registro y sin contar para el tope;
  - si los tests del paquete necesitan contrastar contra una lista fija, lo hacen con un proveedor sobre esa lista (`async () => ({ anclajes, ultimaModificacion })`, con la fecha que el test necesite) o con una entrada interna de `terceros.ts` que **no** sale de `src/index.ts` (pasando de `export *` a exportaciones con nombre). No queda ninguna opción pública del tipo «sin control de anclajes» ni dependiente de `NODE_ENV`.
  - Tests con `REQ-PLA-003` en el título: llamar con `{ anclajes: [] }`, con una lista con anclajes y sin la opción lanza el error de programación sin escribir en la cadena (las filas de `auditoria.registro` no cambian) y sin llamar al recorrido; un test de tipos (`// @ts-expect-error`) en los mismos casos; y un test que importa `@crm/auditoria` (el `index.ts`) y comprueba que no exporta la entrada interna, si la hay.
  - Los tests existentes que hoy pasan una lista fija o ninguna (por ejemplo los de `terceros.test.ts` con `{ anclajes: [anclaje] }`) cambian su **preparación** (un proveedor sobre la lista, con anclajes al día cuando esperan `integra`), no sus títulos ni sus asserts. Si alguno no se puede mantener sin cambiar un assert, la PR lo explica caso por caso.
  - `plataforma/auditoria/SPEC.md` y el JSDoc de `OpcionesDeVerificacionParaTerceros` dicen que el proveedor es obligatorio y por qué (ADR 0021, punto 3).
- **Esquema estricto de verdad (bajo 3).** `validarContenido` rechaza como `esquema` (`AnclajesNoDisponibles` con causa `esquema`, el 503 de anclajes no disponibles en la verificación para terceros) un objeto con `-0`, `7.0` o `7e0` como secuencia y uno con claves repetidas, y sigue aceptando lo que escribe `publicar` de `@crm/archivos` (`JSON.stringify({ secuencia, huella })`). La tarea elige cómo (por ejemplo, comparar los bytes recibidos con `JSON.stringify({ secuencia, huella })` del valor ya validado, o revisar el literal de la secuencia con `^(0|[1-9][0-9]*)$` y detectar claves repetidas) y lo deja en el comentario de `validarContenido` y en el `SPEC.md`. Si elige la comparación con la forma canónica y algún test existente escribe anclajes válidos con otro orden de claves o con espacios, el criterio no cambia esos asserts: usa la revisión del literal. Tests con `REQ-PLA-003` en el título, uno por caso (`-0`, `7.0`, `7e0`, clave repetida), que lanzan el error de anclajes no disponibles por esquema, y uno con el cuerpo exacto de `publicar` que pasa.
- Ningún test existente se afloja: no cambian títulos ni asserts (salvo lo que la PR explique en el bajo 2). `pnpm verificar` pasa.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-15 sobre las PR #314 a #316 (ítem d, que sube a medio; e; f) y revisión independiente de la #315.
- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), puntos 3 y 6; técnico 9.1.4 y 10.2; REQ-PLA-003.
- `origin/tarea/T1-288` (`672c954`): `plataforma/auditoria/src/anclajes.ts` (`proveedorDeAnclajes`, `enCurso`; `validarContenido`), `src/terceros.ts` (`OpcionesDeVerificacionParaTerceros`, `verificarParaTerceros`), `src/index.ts` (`export * from "./terceros.ts"`), `src/terceros.test.ts` y `src/anclajes.test.ts`; `origin/tarea/T1-297` (`264268c`): `plataforma/archivos/src/anclas.ts` (`publicar`, cuerpo `JSON.stringify(ancla)`).

## Notas

- Creada el 2026-12-15 por [T1-306](T1-306-plan-seguimientos-de-las-pr-314-a-316.md).
- **Humana:** `plataforma/auditoria` es zona marcada, toca la verificación que se expone a la CNRT (técnico 10.2) y depende de T1-288, humana. Depende de T1-288 porque corrige el código que entra con la #315.
- La parte de la composición (que `apps/api` pase el proveedor perezoso, con un test que falle con una lista fija o sin anclajes) es un criterio de [T1-257](T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md), que ahora depende de esta tarea.
