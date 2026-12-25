---
id: T1-482
titulo: Red ferroviaria: prioridad alta: corregir los datos y el km de una obra de arte
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-446]
requisitos: [REQ-RED-017, REQ-RED-033]
requiere_humano: true
---

## Objetivo

De una obra de arte no se puede corregir nada: ni el km ni los datos que trae el listado. [T1-446](T1-446-red-ferroviaria-prioridad-alta-corregir-una-obra-de-arte-y-la-condicion-legal-desde-el-principio.md) resuelve la condición legal de los pasos a nivel y deja esto afuera, porque juntas no entraban en una PR revisable. **Tiene que estar antes de la primera toma de posesión:** ese día se congela el inventario.

## Criterio de aceptación

- Se corrigen el km de una obra de arte y los datos que trae el listado, con los mismos dos casos que un paso a nivel: «estaba mal cargado», con motivo, vale desde el principio; «cambió tal día», con fecha, vale desde ese día.
- Nada se pisa ni se borra: queda qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha da lo que regía ese día en todos los que leen esos datos: inventario, comparación con el de inicio, consultas de otros módulos y exportación.
- Volver a importar el mismo listado no deshace la corrección ni duplica la obra.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`. Dos correcciones a la vez no se pisan, con test.
- Un km que pasa al otro lado de un límite de la concesión es un cambio de extensión: 422.
- Corregir algo que rige el día del acta, con el acta pendiente, frena la confirmación con 409. El inventario ya congelado no cambia, con test.
- En `src/http/actaDeTdP.test.ts`, `pasosSinCondicionLegal` se prueba también con un paso que ya tiene la condición cargada (espera 1) y con otro que vuelve a «sin dato» (espera 2): hoy ninguno la tiene, y daría bien aunque contara todos los pasos.
- `SPEC.md` («Condición legal») y el comentario de `src/aplicacion/inventarioDeInicio.ts` dejan de decir que se congela lo que «se conocía ese día». Se congela la condición que rige el día del acta según todo lo registrado hasta congelar, incluidas las correcciones cargadas después de esa fecha.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; REQ-RED-017 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** lo que no se corrija antes del acta queda en la línea de base.
- Es la mitad que falta de [T1-446](T1-446-red-ferroviaria-prioridad-alta-corregir-una-obra-de-arte-y-la-condicion-legal-desde-el-principio.md) (PR #489), 2026-12-25. Las dos últimas correcciones las pidió la sesión de revisión en esa PR.
- **Qué se hizo:** `POST /red/correcciones/datos-de-obras-de-arte` corrige el km, el tipo, el tablero, la longitud, la luz, el material, la provincia, los cuatro estados y las observaciones, con `mal-cargado` y `cambio`. La migración 0025 agrega la tabla de correcciones y no toca las obras cargadas. Todas las lecturas de obras de arte pasan por una sola consulta a la fecha.
- **Plan seguido:** los controles, los candados, la regla de tramos, la auditoría y la forma de guardar lo que decía antes de T1-419, que ya usó T1-446. Una sola diferencia: una obra de arte no tiene ruta para completar lo que el anexo dejó «sin dato», así que se registra por esta misma, y lo mal cargado puede volver a «sin dato» (`null`); el km, no.
- **Calificación (REQ-RED-018):** la del inventario inicial sale del estado general. Corregido como mal cargado desde el principio, cambia también esa calificación, que es lo único que se compara de una obra con el inventario de inicio. Con `cambio` el estado se lee desde su día, pero la calificación no se mueve: el técnico 27.9.1 la ata a una inspección. Hay una excepción: si el estado general estaba «sin dato» y el `cambio` vale desde el primer día de la obra, vale desde el principio y agrega la calificación, igual que `mal-cargado`.
- **Quiénes leen obras de arte:** la lectura a una fecha, las cercanas y la ficha (el puerto para otros módulos), el listado para relevar, los elementos que se congelan, la comparación con el de inicio (la calificación), la importación repetida y la exportación, que lleva lo cargado y cada corrección en dos tablas. El tablero de la carga solo cuenta y los vínculos de un activo solo miran el ramal, que no se corrige.
- **Acta pendiente:** además del inventario, la confirmación compara qué correcciones de obras de arte rigen el día del acta. Cubre las obras de fuera de la concesión, que no se congelan, y un ida y vuelta. Esa parte de la huella va solo si hay alguna corrección, para no invalidar un acta registrada antes de desplegar esto; no hay un test con un acta de una versión anterior.
- **Asserts que cambian en tests existentes:** en `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben no tenía `post /red/correcciones/datos-de-obras-de-arte` y ahora la exige. Ningún otro. En `src/http/actaDeTdP.test.ts` se suman dos pruebas, y la de lo que no frena la confirmación corrige también una obra de arte desde después del acta y sigue exigiendo 201.
- **Límites:** no hay ruta para calificar una obra por una inspección, ni para sumar o dar de baja una; las tres quedan como estaban. Corregir el ramal tampoco se puede, igual que en un paso a nivel. El evento nuevo `red-ferroviaria.datos-de-obra-de-arte-corregidos` todavía no lo consume nadie. La ruta no controla si la provincia corregida es la de la jurisdicción del km. En los pasos a nivel, el 409 por quedar igual a otro se controla solo el día en que empieza la corrección y hoy, no en los días del medio (`modulos/red-ferroviaria/src/aplicacion/correccionesDePaso.ts:109`): esta tarea no lo toca y necesita otra.
- **Revisión:** la hicieron dos revisores en contexto limpio, de código y de seguridad, sobre `0b183bf`, sin hallazgos críticos ni altos. Se corrigió: el 409 por quedar igual a otra obra se controla en todos los días que toca la corrección, no solo en el primero y hoy (antes podían quedar dos iguales en el medio, y congelarse las dos si el acta caía ahí); el tablero pedido se controla con la clase que queda aunque sea el que ya estaba guardado; y se aclaró, acá y en `SPEC.md`, la excepción de la calificación con `cambio`. Los dos arreglos de código tienen su test, visto en rojo antes.
- **Verificación:** los tests por ruta se vieron en rojo contra el código anterior, y cinco partes del código rotas a propósito (la huella del acta, el candado, el reconocimiento al reimportar, la fecha de la lectura y el límite) hicieron fallar cada una su test. Antes de la revisión se corrieron `modulos/red-ferroviaria` y los tests de `apps/` que leen la red (125 archivos, 1874 tests en verde); después de los arreglos, `modulos/red-ferroviaria` completo (111 archivos, 1025 tests en verde). La corrida completa con cobertura queda para el CI.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede corregir el km y los datos del listado de una obra de arte, siempre con motivo: desde el principio si estaba mal cargado, o desde un día si cambió. Lo que decía antes queda guardado. Si corrige desde el principio el estado general, cambia también la calificación con que la obra entra en el inventario que congela el Acta de TdP. Con un acta pendiente, corregir algo que rige ese día impide confirmarla y hay que registrarla de nuevo. En `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben no incluía la de corregir obras de arte y ahora la exige.
- **Por qué es sensible:** La calificación y los datos que se congelan son la línea de base contra la que se mide si el concesionario dejó empeorar una obra (contrato 9.6.7). Una corrección cambia también lo que se lee para fechas pasadas.
- **Qué mirar:** ¿Está bien que el concesionario pueda, solo con un motivo y sin que lo apruebe otra persona, corregir el estado general que trae el listado del pliego, y que con eso cambie la calificación con que la obra entra en el inventario del acta?
- **Si está mal:** Antes del acta, una obra puede congelarse con una calificación, un km o un dato equivocado; lo congelado no cambia con esta corrección. Después del acta, una corrección equivocada del estado general puede mostrar como empeorada una obra que no empeoró. La red se corrige de nuevo desde el principio, y quedan guardados lo que decía cada vez, quién lo cambió y por qué. La calificación de una inspección no se cambia por acá.
