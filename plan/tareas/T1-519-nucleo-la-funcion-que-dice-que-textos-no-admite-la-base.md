---
id: T1-519
titulo: Núcleo: la función que dice qué textos no admite la base
etapa: 1
modulo: plataforma/nucleo
estado: hecha
depende: [T1-513]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: false
---

## Objetivo

PostgreSQL no admite el carácter U+0000, y un surrogate UTF-16 sin pareja se guarda cambiado y sin aviso, o da un error si va a `jsonb`. [T1-513](T1-513-acceso-un-texto-con-un-caracter-nulo-responde-422.md) lo resolvió para acceso con una función propia. El mismo problema está en los demás módulos: para no copiarla en cada uno, la función pasa a la plataforma.

## Criterio de aceptación

- `@crm/nucleo` exporta la función pura que, con una entrada y su esquema, dice qué campos tienen un texto que la base no admite, y el error 422 `texto-no-admitido` con esos campos, sin repetir lo recibido. Hace lo mismo que la de acceso.
- Si el esquema usa algo más que `properties` e `items` (`oneOf`, `anyOf`, `allOf`, `$ref`), lo recorre o falla con un error claro: no lo pasa por alto en silencio.
- Tests de la función, con objetos anidados, listas y un cuerpo que es solo un texto. No cambia ningún módulo. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- Prioridad baja por el 500, pero **tiene que estar antes de cargar datos reales de sucesos**, junto con [T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md).
- Pedida por la sesión de revisión en la PR #531, 2026-12-25. Se partió en tres porque cada tarea toca un solo módulo: esta, el montaje en la API ([T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md)) y el cambio en acceso ([T1-521](T1-521-acceso-usa-el-control-de-textos-comun.md)).

### Qué se hizo

En `plataforma/nucleo/src/textosAdmitidos.ts`, exportado por `@crm/nucleo`:

- `camposNoAdmitidos(valor, esquema)`: los campos con un texto que la base no admite.
- `textoNoAdmitido(errores)`: el 422 `texto-no-admitido`, sin repetir lo recibido.
- `revisarEsquemaDeTextos(esquema)`: falla si el esquema usa algo que el control no sabe recorrer. Es para llamarla una vez por esquema al arrancar; deja listo el recorrido, que después no se vuelve a preparar.
- `MAXIMO_DE_TEXTOS_INFORMADOS` (100).

Qué recorre: `properties`, `items` con un esquema, `additionalProperties` con esquema, y `oneOf`, `anyOf` y `allOf` en cualquier nivel. Suma lo de todas las alternativas, así que cada campo sale una sola vez.

Qué falla con un error que dice el lugar: toda palabra que no esté en su lista (`$ref`, `$defs`, `patternProperties`, `prefixItems`, `if`, `not`, `content` y cualquier otra), `items` como lista, un esquema vacío o `true` (también `additionalProperties: true`), un `object` sin `properties` ni `additionalProperties`, un `array` sin `items`, claves o elementos sin `type`, una combinación que mezcla una lista con algo que no lo es (se declara `type: ["array", "null"]`), y un esquema que se contiene a sí mismo.

Diferencias con la de acceso, todas fuera de lo que usan sus esquemas o sus tests:

- Informa hasta 100 campos y, si llega a ese número, el detalle termina en «puede haber más». El control va antes de la validación, cuando `maxItems` todavía no cortó nada: sin tope, un cuerpo de 1 MiB podía pedir una respuesta de más de cien mil errores.
- El tercer parámetro (`campo`) no está: solo lo usaba la recursión.
- Con varias alternativas mira más de un nivel de lista: ajv, con `coerceTypes: "array"`, puede sacar uno por alternativa. Probado con Fastify: con `anyOf: [number, string]`, `[["t"]]` llega al caso de uso como `"t"`.

Si las claves son datos del usuario, el campo se nombra por su posición, contada desde 1: `contenido[clave 2]`. Si la clave tiene uno de esos caracteres, el mensaje empieza con «La clave no puede contener…».

### Qué usan los esquemas de entrada de hoy (para la T1-520)

Se cargaron los nueve plugins de `apps/api/src/registro.ts` en un Fastify vacío y se recorrió el esquema de la dirección, la consulta y el cuerpo de cada ruta: 377 rutas, 297 esquemas distintos. `revisarEsquemaDeTextos` acepta los 297. Las rutas propias de `apps/api` (salud y OpenAPI) no declaran entrada.

| Qué | Dónde (entrada) |
| --- | --- |
| `anyOf` | `modulos/peaje/src/http/esquemas.ts`:79, 84 y 86; `modulos/sucesos/src/http/esquemasDeComunicaciones.ts`:106 (dentro de una lista); `modulos/red-ferroviaria/src/http/esquemasDeEscritura.ts`:406 (dentro de `additionalProperties`, con un objeto entre las alternativas) |
| `oneOf` | `modulos/ambiente/src/http/esquemasDeResiduos.ts`:97 |
| `additionalProperties` con esquema: las claves son datos del usuario | `modulos/sucesos/src/http/esquemasDelExpediente.ts`:89 (`contenido` de un documento y de su versión); `modulos/sucesos/src/http/esquemasDePedidosYPaso.ts`:34 (`contenido` del pedido de informe y del descargo); `modulos/red-ferroviaria/src/http/esquemasDeEscritura.ts`:405 (`valor` de un segmento de capa, en el alta y en la corrección) |
| `propertyNames` | `esquemasDelExpediente.ts`:88 y `esquemasDePedidosYPaso.ts`:33: solo limita la clave, no agrega textos |
| `items` | siempre un esquema (44), también una lista de listas (`vertices` de los ejes, en red) |
| `allOf`, `$ref`, `$defs`, `patternProperties`, `prefixItems`, `items` como lista, `if`/`then`/`else`, `not`, `additionalProperties: true` | ninguna entrada |

Solo en respuestas, que el control no mira: `anyOf` en `modulos/bienes/src/http/esquemasDeLineaDeBase.ts`:212 y 213, `modulos/sucesos/src/http/esquemas.ts`:268 y `modulos/peaje/src/http/esquemas.ts`:121; `additionalProperties` con esquema en `modulos/sucesos/src/http/esquemasDelExpediente.ts`:134 y `modulos/red-ferroviaria/src/http/esquemas.ts`:237; `additionalProperties: true` en `modulos/red-ferroviaria/src/http/esquemas.ts`, `modulos/red-ferroviaria/src/http/esquemasDeEscritura.ts`:55 y 696, `modulos/sucesos/src/http/esquemasDeDatosReservados.ts`:34 y `modulos/exportacion/src/http/esquemas.ts`:103.

Lo que la T1-520 tiene que saber:

- **Claves sin declarar:** Fastify las descarta solo con `additionalProperties: false`. Todos los objetos de los cuerpos y las consultas de hoy lo tienen. Si uno nuevo no lo pone, esas claves llegan al caso de uso y este control no las mira ni lo avisa: conviene que el test de la T1-520 lo exija. En los parámetros de la dirección no hace falta.
- **Rutas sin esquema de cuerpo:** son 12 de `POST` y `PATCH`, y no se miran. Hay 81 `GET` sin esquema de consulta.
- **Red ferroviaria:** 33 rutas validan sin convertir tipos, así que ahí `["x"]` sigue siendo un 400 si el texto es bueno y pasa a 422 si no lo es. Además red ya responde 400 por estos textos en sus escrituras (`modulos/red-ferroviaria/src/aplicacion/escrituraDelUsuario.ts`): con el control común va a responder 422 antes.
- **Claves con patrón:** una clave de `contenido` con uno de estos caracteres hoy responde 400 por `propertyNames`; con el control, 422.

### Qué queda sin probar

- No está montada en ninguna ruta: hasta la T1-520 no cambia lo que hace el sistema.
- El inventario y la comparación de abajo se hicieron con un programa que no quedó en el repo.

### Verificación

- Los tests se vieron fallar antes del código: los 33 en rojo.
- Comparada con la de acceso en 86.400 entradas al azar, sobre los 288 esquemas que solo usan `properties` e `items`: ninguna diferencia (36.363 tenían errores).
- Costo medido: una lista de un millón de textos, 0,14 s; un objeto de un millón de claves libres, 0,9 s; un texto de 39 millones de unidades UTF-16, 0,08 s. Un test pasa 200.000 niveles anidados donde el esquema no los declara.
- **Revisión:** primero la hizo quien escribió el código. Después lo leyeron revisores en contexto limpio sobre `0d4199e`, sin hallazgos graves. Encontraron dos huecos, que ninguna entrada de hoy usa: con `anyOf: [null, lista]`, un texto con un nivel de lista de más llegaba al caso de uso sin que el control lo viera; y un esquema sin `type` se daba por bueno aunque admite cualquier forma. Los dos ahora fallan al revisar el esquema, con tests vistos en rojo. Se volvió a comprobar que los esquemas de todas las rutas de hoy pasan la revisión.
- Pasos corridos por separado: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `plataforma/nucleo` y `modulos/acceso/src/dominio`. La corrida completa del repo queda para el CI.
- No cambió ningún assert de los tests que ya existían.
