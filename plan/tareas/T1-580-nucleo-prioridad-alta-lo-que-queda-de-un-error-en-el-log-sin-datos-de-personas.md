---
id: T1-580
titulo: Núcleo: prioridad alta: lo que queda de un error en el log, sin datos de personas
etapa: 1
modulo: plataforma/nucleo
estado: hecha
depende: [T1-537]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

El mensaje y el `detail` de un error de la base pueden citar el dato de una persona, y la API y el worker escriben el error entero en su log. Los dos necesitan la misma función, y va acá para no tener dos. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Una función pura recibe cualquier cosa lanzada y devuelve lo que puede ir al log: la clase, el código, el nombre de la restricción y el de la tabla, y las líneas de la pila **sin su encabezado, que repite el mensaje**.
- No devuelve `message`, `detail`, `where`, `hint`, `query`, `parameters` ni las causas enteras. De una causa y de un `AggregateError` queda lo mismo, con un tope de cuántas.
- El código usa `codigoDelError`. La clase es la escrita en el código y no el `name` del error, que admite cualquier texto. La restricción y la tabla entran solo si tienen forma de identificador.
- La pila se reconoce por la forma de sus líneas: un mensaje de varios renglones, o uno que imita un paso de la pila, no deja texto. La nota dice qué límite queda.
- Nunca lanza otro error: con una propiedad que falla al leerse, un ciclo o algo que no es un `Error`, devuelve lo que pueda.
- Tests con errores reales de PostgreSQL que citen un nombre en el mensaje y en el `detail`, o con su copia exacta si el paquete no puede usar la base. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #591, 2026-12-29, por delegación.
- La usan [T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md) y [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md). Acá no se cambia ningún log.

### Qué se hizo (2026-12-29)

- **`resumenDelError(error)`**, en `src/erroresEnRegistros.ts`, con su tipo `ResumenDelError`. Es una lista de lo que queda, no de lo que se saca: `clase`, `codigo`, `restriccion`, `tabla`, `pila`, `causa`, `errores` y `sinMostrar`. Son textos, un número, listas y objetos comunes, que pino escribe como están.
- **Sale por `@crm/nucleo/errores-en-registros`, no por la entrada principal.** Usa `codigoDelError`, que importa `node:dns` y `node:util`, y `src/entradas.test.ts` no deja que `index.ts` los alcance (T1-537, ADR 0010). La API y el worker pueden importar esa entrada.
- **Clase y código:** los de `codigoDelError`, que no cambia, y además se mira la forma. El de un error de dominio queda si es como `no-encontrado`, y el estado HTTP, si está entre 100 y 599. Si leer el código falla, queda la clase.
- **Restricción y tabla:** solo de un `DatabaseError`, en minúsculas, cifras y «_», hasta 63. Una restricción con un texto entre comillas no queda.
- **Causas y `AggregateError`:** hasta 10 errores en total y 5 niveles. Uno que ya salió no se repite. `sinMostrar` dice cuántas de las causas directas de cada error faltan.
- **Nunca lanza otro error.** Lo que no se puede leer falta, y si no se puede leer ni la clase, dice «ilegible».

### Cómo se reconoce la pila

- **De cada paso queda solo el lugar**, desde la carpeta del repositorio: `modulos/bienes/src/aplicacion/ocupantes.ts:27:212`, `node_modules/…/client.js:694:17` o `node:internal/…:104:5`. El nombre de la función no queda: en Node 24, el de `{ [nombre]() {} }` sale en la pila con el valor de `nombre`. Con el archivo y la línea se la encuentra igual. Tampoco queda lo que está antes de esa carpeta, que puede llevar el usuario de la máquina, ni lo que sigue a un «?».
- **Un paso que no nombra un archivo no queda:** `Array.map (<anonymous>)`, `Promise.all (index 0)`, `eval`, `data:` y `https:`.
- **Cuentan los renglones del final de la pila** que empiezan con «    at », menos los que están en el nombre o en el mensaje del error. V8 separa los pasos solo con «\n»: un «\r» o un separador unicode es parte del texto.
- **Topes:** los primeros 30 pasos, mil letras por paso y las últimas 256.000 letras de la pila. Dos millones de letras armadas para frenar las expresiones regulares tardan centésimas de segundo.

### Límites

- **Un renglón imitado puede dejar una ruta** si se dan tres cosas: imita un paso con una ruta de las nuestras (`apps/persona.ts:1:2`), está pegado a los pasos de verdad y el mensaje cambió después de leerse la pila, o no se puede leer. En ese caso nada en el texto lo distingue de un paso real. Queda la ruta, sin espacios ni acentos, y no el resto del renglón. Lo mismo con el nombre calculado de una función que lleve un salto de línea y ese mismo texto.
- **Un nombre con forma de identificador pasa** si alguien lo usa de verdad como clase, código, tabla, restricción, archivo o carpeta: una clase armada en marcha con `juana`, o un `ErrorDeDominio` con el código `juana-perez`. Esos nombres los escribe el código, no un dato.
- **Si el mensaje copia la pila del mismo error o de otro**, los pasos que coinciden letra por letra no salen: se pierde una pista, no se escapa un dato.
- **Un archivo fuera de `apps`, `plataforma`, `modulos`, `herramientas` y `node_modules`** no deja su paso, ni uno con espacios o acentos dentro de esas carpetas.
- **Los códigos que `codigoDelError` no conoce** (`HPE_…`, `UND_ERR_…`, los de un certificado) no salen: queda la clase y la pila. Los errores del almacén siguen con lo suyo en cada módulo.

### Para T1-581 y T1-582

- `import { resumenDelError } from "@crm/nucleo/errores-en-registros"`. Conviene escribirlo con una clave propia del log y no como `err`, que pino pasa por su propio formato de errores.
- El de un error de dominio trae su código y no su mensaje.

### Verificación

- **En rojo antes del código:** 49 tests, porque la función no existía.
- **PostgreSQL:** el paquete no depende de `pg`, así que los tests llevan la copia exacta de los campos de tres errores reales de PostgreSQL 17.5 leídos con `pg` 8.23.1 (23505, 22P02 y 23514), con un nombre inventado. Aparte, con una prueba que no quedó en el repo, se pasaron por la función los errores reales de la base local y uno de `fetch`, corriendo con `tsx` como en producción: no apareció el nombre y la pila señaló la consulta.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `plataforma/nucleo`, `plataforma/eventos`, `apps/worker` y `apps/api`. `pnpm verificar` entero, con cobertura, queda para el CI.
- No cambió ningún assert existente ni ningún log.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** hay una función que dice qué puede quedar de un error en el log: su clase, su código, el nombre de la restricción y de la tabla de la base, y en qué archivo y línea falló. Todavía no la usa nadie: la API y el worker la suman en T1-581 y T1-582.
- **Por qué es sensible:** el mensaje de un error de la base puede citar el nombre o el documento de una persona, y hoy el log lo guarda entero (Ley 25.326, arts. 4 y 9). Si esta función dejara pasar un dato, lo haría en la API y en el worker a la vez.
- **Qué mirar:** quien investigue una falla va a ver, por ejemplo, «DatabaseError 23505, personas_de_prueba_nombre_unico, modulos/bienes/src/aplicacion/ocupantes.ts:27», sin el mensaje ni el nombre de la función. ¿Alcanza para encontrarla?
- **Si está mal:** se agrega lo que falte en la función, en un solo lugar; lo que ya se escribió en el log sin ese dato no se recupera.
