---
id: T1-580
titulo: Núcleo: prioridad alta: lo que queda de un error en el log, sin datos de personas
etapa: 1
modulo: plataforma/nucleo
estado: lista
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
