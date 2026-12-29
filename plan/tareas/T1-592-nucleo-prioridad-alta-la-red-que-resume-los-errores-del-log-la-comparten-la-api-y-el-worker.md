---
id: T1-592
titulo: Núcleo: prioridad alta: la red que resume los errores del log la comparten la API y el worker
etapa: 1
modulo: plataforma/nucleo
estado: hecha
depende: [T1-581]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

[T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md) dejó en `apps/api/src/sinErroresEnteros.ts` una red para lo que escriben los demás con el mismo log: si alguien pasa un error entero, queda su resumen. El worker necesita la misma y no puede importar de `apps/api`. Si se copia, un arreglo en una no llega a la otra. **Tiene que estar antes de [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md), y las dos antes de cargar datos reales.**

## Criterio de aceptación

- `sinErroresEnteros` está en `plataforma/nucleo` y sale por `@crm/nucleo/errores-en-registros`, con el mismo comportamiento y sin sumar dependencias.
- Tests propios en `plataforma/nucleo`: un error como primer argumento, en `err`, en otra clave, en una lista y entre los datos del texto; un objeto lanzado que no es un `Error`; una línea sin texto, y un texto que repite el mensaje.
- Uno usa un error con la forma de los de PostgreSQL, con un nombre en `message` y en `detail`: no aparece en ninguna parte del resultado.
- Acá no se toca `apps/api`: su copia la saca [T1-593](T1-593-api-una-respuesta-que-falla-al-enviarse-no-le-muestra-el-error-al-usuario.md).
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #599, 2026-12-29, por delegación.

### Qué se hizo (2026-12-29)

- `sinErroresEnteros` está en `plataforma/nucleo/src/erroresEnRegistros.ts` y sale por `@crm/nucleo/errores-en-registros`. El código es el de `apps/api/src/sinErroresEnteros.ts`, sin cambios. Va en el mismo archivo que `resumenDelError` y no en uno propio, porque usa sus funciones y la entrada tendría que importarlo: sería un ciclo.
- No suma dependencias ni módulos de Node: `entradas.test.ts` sigue igual y en verde.
- El comentario se reescribió para que valga para la API y el worker. Suma un límite que ya existía: los datos fijos de un logger hijo no pasan por el gancho.
- `docs/arquitectura.md`: una línea que dice dónde está la red y cómo se monta.
- **Hasta [T1-593](T1-593-api-una-respuesta-que-falla-al-enviarse-no-le-muestra-el-error-al-usuario.md) hay dos copias.** Un arreglo de la red antes de eso va en las dos. El worker todavía no la usa: la monta [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md).

### Qué cuidan los tests (`sinErroresEnteros.test.ts`)

- Un error con la forma de los de PostgreSQL, con un nombre en `message` y en `detail`: como primer argumento, en `err`, en otra clave, en una lista, entre los datos del texto y en el lugar del texto; con texto, sin él y con el mensaje repetido en el texto o en `msg`. Se compara el resultado exacto y se busca el nombre en todas las propiedades, también en las que JSON no escribe.
- En `err`, algo lanzado que no es un `Error`: un objeto, un texto o un número.
- Lo que ya cuidaba la copia de la API: `err` en `undefined` o `null`, y el objeto `{ codigo }` en una clave cualquiera, pasan igual, sin copiarse.
- No cambia el objeto ni la lista que recibe, y un mensaje que falla al leerse no impide escribir la línea.

No se cambió ningún assert existente.

### Verificación

- **En rojo antes del cambio:** los 38 tests que llaman a la función.
- **Mismo comportamiento que la copia:** los tests nuevos pasan también contra la copia de la API, y `fallasEnElLog.test.ts` y `log.test.ts` pasan sin cambios con la API usando la del núcleo. Las dos pruebas fueron temporales y no están en la PR.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `plataforma/nucleo`, `plataforma/eventos`, `apps/api` y `apps/worker`. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** la regla que reemplaza cada error por su resumen antes de escribirlo en el log pasó a la parte común del sistema, para que la usen la API y el worker. Funciona igual que la que ya tenía la API. Con esta tarea sola no cambia lo que se escribe en ningún log.
- **Por qué es sensible:** el mensaje de un error de la base puede citar el nombre o el documento de una persona, y el log lo lee gente que no tiene por qué verlo (Ley 25.326, arts. 4 y 9). Un error en esta regla alcanza a los dos procesos.
- **Qué mirar:** en `sinErroresEnteros.test.ts`, ¿falta alguna forma de pasarle un error al log? La regla no busca más adentro que una clave o una lista del objeto, ni en un texto armado con el mensaje.
- **Si está mal:** se corrige en `plataforma/nucleo` y llega a los que la usan; hasta T1-593, también en la copia de la API. Lo que ya se escribió en un log con datos de una persona hay que borrarlo aparte.
