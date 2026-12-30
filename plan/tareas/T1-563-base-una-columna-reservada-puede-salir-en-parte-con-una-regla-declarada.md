---
id: T1-563
titulo: Base: una columna reservada puede salir en parte, con una regla declarada
etapa: 1
modulo: plataforma/db
estado: hecha
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`exportarEsquemaCompleto` deja afuera enteras las columnas marcadas `reservado` y rechaza a propósito una regla sobre ellas. [T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md) necesita sacar el inventario inicial y el informe conjunto con los nombres tapados, sin quitarles la marca.

## Criterio de aceptación

- Una opción nueva, `reglasDeReservadas`, con la misma forma que `reglas`, como la describe la nota de T1-509.
- Vale solo para una columna que la migración marca `reservado`. Falla, antes de escribir nada, si la columna no existe, no está marcada, es una credencial, es parte de la clave primaria, es de una tabla reservada entera o está también en `reglas`. Un test por cada rechazo.
- Sin `incluirReservados`, la columna sale con lo que devuelve la regla, está en `columnasTratadas` y no en `excluidos.columnas`. La regla recibe esa columna además de las que hoy recibe, y ninguna otra reservada.
- Si la regla lanza, o no devuelve un texto o `null`, la exportación falla sin citar el valor.
- Con `incluirReservados` la regla no se aplica y el archivo es el de hoy.
- Una columna marcada sin regla propia sigue afuera, y `reglas` sigue fallando sobre una reservada: los asserts de `plataforma/db/src/exportacionConReglas.test.ts` no cambian. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; técnico 9.2.6; REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- Decidida por la sesión de revisión en la PR #574, 2026-12-28, por delegación.
- **Hecho (2026-12-28).** `exportarEsquemaCompleto` acepta `reglasDeReservadas`, como la describe la nota de T1-509. `exportarEsquema` (con filtros) no la acepta: si le llega, falla. El plan fue: tests en rojo, código en `plataforma/db/src/exportacion.ts`, y sacar de a uno cada control para ver fallar su test.
- **«Marcada» es lo que dice el catálogo de la base.** Una columna que solo reserva quien llama, en `reservados.columnas`, no alcanza: falla.
- **Rechazos que no estaban en la lista:**
  - La columna está marcada y además en `reservados.columnas`: quien llama pide las dos cosas, y falla. Es la misma idea que la de `reglas`. T1-509 no la tiene que poner en las dos.
  - La regla no es una función.
- **Todos los rechazos valen también con `incluirReservados`,** como los de `reglas`, para que un error de nombre no aparezca solo en una de las dos formas. Ahí la regla no se llama nunca.
- **La columna de una vista** no existe para la exportación, que lee solo tablas. **Una columna generada** marcada admite su regla como cualquier otra.
- **Si el rol no puede leer la tabla,** la columna sigue en `excluidos.columnas` y no en `columnasTratadas`, porque no salió nada de ella.
- **Las reglas de `reglas` tampoco ven** la columna reservada que tiene su regla: reciben lo mismo que antes.
- **Sin cubrir, y ya pasaba antes:**
  - En una tabla sin clave primaria las filas se ordenan por su texto original, con las columnas reservadas incluidas, y el orden puede dar una pista (T1-479). Las dos tablas de T1-509 tienen clave primaria.
  - Si otra columna guarda el mismo valor (la que apunta a ella con una clave foránea, o una generada a partir de ella) y la migración no la marca, sale en claro. La regla cambia solo su columna.
  - Se comprueba que la regla devuelva un texto, no qué dice ese texto.
- **Tests:** `src/exportacionConReglasDeReservadas.test.ts`, 37, con el esquema creado por el migrador y leído con `crm_exportacion`. Antes del código fallaban 32; los otros 5 fijan lo que no tenía que cambiar, con la salida del código anterior pegada en el test. Se sacaron o cambiaron de a uno 13 controles y en todos falló algún test.
- **No cambió ningún assert de tests que ya existían.** `src/exportacionConReglas.test.ts` no se tocó.
- **Verificación local:** lint, tipos, límites y trazabilidad en verde. Vitest en verde en `plataforma/db`, `apps/worker`, `modulos/exportacion`, la exportación de `apps/api` y los tests de los módulos que llaman a `exportarEsquemaCompleto`: 1169 tests, con Node 24. La corrida completa con cobertura queda para el CI.
- **Revisión:** la hizo el mismo agente que implementó. Falta una independiente.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** hasta ahora, una columna marcada como reservada quedaba afuera entera cuando no se pedían los datos reservados. Ahora quien exporta puede pasar una función que decide qué sale de ella, en una opción aparte (`reglasDeReservadas`), y el manifiesto la lista como tratada y no como excluida. Sin esa opción, el paquete sale igual que antes. Con los datos reservados también, y la función no se llama. No cambió ningún assert de tests que ya existían.
- **Por qué es sensible:** abre una salida para columnas que hasta ahora no salían de ninguna forma sin los datos reservados (Ley 25.326, art. 4; técnico 9.2.6). Todavía no la usa nadie: la primera es T1-509, con el inventario inicial y el informe conjunto.
- **Qué mirar:** ¿está bien que la exportación confíe en lo que devuelve la función? Comprueba que la columna esté marcada en la base y que lo devuelto sea un texto, pero no que los nombres estén tapados: eso lo tiene que probar cada función, en T1-509.
- **Si está mal:** se saca la opción de `plataforma/db/src/exportacion.ts`, sin migración, y las columnas marcadas vuelven a quedar afuera enteras. Si una función deja pasar un nombre, la exportación termina bien y el nombre sale en el paquete. Si la función falla, falla la exportación entera, y el error dice la columna y el número de fila, sin el valor.
