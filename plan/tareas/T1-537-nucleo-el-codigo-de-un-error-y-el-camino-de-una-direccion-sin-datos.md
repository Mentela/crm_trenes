---
id: T1-537
titulo: Núcleo: el código de un error y el camino de una dirección, sin datos
etapa: 1
modulo: plataforma/nucleo
estado: hecha
depende: [T1-512, T1-527]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: false
---

## Objetivo

Dos reglas para no guardar datos de personas ya están escritas en un solo lugar cada una, y otros paquetes las necesitan sin poder importarlas: qué se puede guardar de un error (`apps/worker/src/codigoDelError.ts`, [T1-512](T1-512-worker-el-motivo-de-una-exportacion-fallida-no-lleva-el-mensaje-del-error.md)) y cómo se corta una dirección (`plataforma/identidad/src/direccion.ts`, [T1-527](T1-527-identidad-lo-que-sigue-al-camino-de-la-direccion-no-queda-en-la-auditoria.md)). Pasan a `plataforma/nucleo`.

## Criterio de aceptación

- `@crm/nucleo` ofrece las dos funciones, con el mismo resultado que hoy para las mismas entradas, y sus tests.
- **`apps/web` también usa `@crm/nucleo`**, y `codigoDelError` importa `node:dns` y `node:util`: va en una entrada aparte del paquete (por ejemplo `@crm/nucleo/errores-en-registros`) o sin esos módulos. La web compila igual que antes y no los lleva.
- La del camino saca el esquema, el servidor, el usuario, la clave y todo lo que sigue al primer «?» o «#», y no lanza.
- No cambia ningún otro paquete: los que las usan tienen su tarea. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- Prioridad media: la esperan T1-538 a T1-541.
- Acordada con la sesión de revisión en las PR #549 y #550, 2026-12-28.

### Qué se hizo (2026-12-28)

- **`soloElCamino`**, en `@crm/nucleo` (`src/direccion.ts`): la función de identidad, sin cambios. No importa nada. Las pantallas igual no la pueden importar desde `@crm/nucleo`, que lleva `node:crypto` por los ids (ADR 0010): si una la necesita, va en una entrada propia.
- **`codigoDelError`**, en `@crm/nucleo/errores-en-registros` (`src/erroresEnRegistros.ts`): la del worker, sin cambios. Es una entrada aparte porque importa `node:dns` y `node:util`.
- `src/entradas.test.ts` sigue los `import` desde cada entrada y falla si la principal alcanza un módulo de Node que no sea `node:crypto`, que ya usaban los ids.
- Una línea en `docs/arquitectura.md`.
- Nadie las usa todavía: los otros paquetes siguen con su copia hasta su tarea.

### Para las tareas que siguen

- **T1-538:** `soloElCamino("http://usuario:clave@servidor/camino?x=1")` da `/camino`, y con una dirección vacía o sin camino da `/`; `sinConsulta` devolvía el texto vacío. El corte de la consulta del modo degradado (`inicioDeLaConsulta`) sigue en la API, como pide esa tarea.
- **T1-539:** mismo nombre y mismo resultado que `src/direccion.ts` de identidad: cambia el `import`.
- **T1-540:** mismo nombre y mismo resultado que en el worker. `DONDE_QUEDO_EL_MENSAJE` no pasó al núcleo, porque es un texto que nombra al log del worker: al borrar la copia, la constante queda en `apps/worker`.
- **T1-541:** `@crm/eventos` ya depende de `@crm/nucleo`: no hace falta tocar su `package.json`. El texto que acompañe al código lo pone esa tarea.

### Límites

Son los de las funciones originales, que esta tarea no cambia:

- Lo que va dentro del camino queda, también un `?` o un `#` codificados. Una dirección sin esquema (`//usuario:clave@servidor/camino` o `usuario:clave@servidor/camino`) se toma entera como camino, igual que en los tests de T1-527. Lo mismo si hay un espacio o un salto de línea delante del esquema. Si la clave lleva una `/` sin codificar, el servidor termina ahí y lo que sigue queda como camino.
- `codigoDelError` copia el `codigo` de un `ErrorDeDominio` tal cual: lo escribe nuestro código, y no tiene que armarse con un dato.

### Verificación

- **En rojo antes del código:** los tests de las tres piezas, porque ni las funciones ni la entrada existían. El de las entradas se vio en rojo además exportando `erroresEnRegistros.ts` desde la principal.
- **Mismo resultado que las copias**, con una prueba que no quedó en el repo: 500.000 direcciones al azar y 846 errores, sin diferencias. Los casos de los tests originales están todos en los nuevos.
- **La web:** `vite build` antes y después del cambio da los mismos archivos, byte por byte.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `plataforma/nucleo`, `plataforma/identidad`, `apps/api` y `apps/worker` (63 archivos, 973 tests). `pnpm verificar` entero, con cobertura, queda para el CI; la revisión independiente, para la sesión de revisión.
- No cambió ningún assert existente. No es sensible: no toca ninguna ruta de esa lista y no cambia qué se guarda en ningún lado. Lo que sí lo cambia va en T1-538 a T1-541, que están marcadas.
