---
id: T1-468
titulo: Red ferroviaria: partir un segmento de clase sin pedir otro acto
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-444]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

La Clase de Vía recibida se carga para el segmento de clase entero. Si el relevamiento da dos clases dentro de uno, hay que achicarlo y dar de alta el resto, y [T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md) pide un acto de la AC en los dos pasos aunque la exigida no cambie. Sin ese acto, se congela un solo valor para todo el segmento. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Un segmento de clase se parte en un km, en una sola operación. Las dos partes conservan la clase exigida, su vigencia y el acto que la respalda, sin pedir uno nuevo.
- Después, cada parte recibe su clase recibida con su fundamento.
- Partir no cambia la exigida en ningún km ni en ningún día, y queda auditado. No sirve para esquivar el acto de una suba: con test.
- Con el acta confirmada, lo congelado no cambia. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo III; REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** la clase recibida es la línea de base que se congela.
- Vista en la revisión de la PR #467, 2026-12-25.
- **Plan:** la regla pura (qué versiones se reemplazan y con qué partes), la excepción en la base, el caso de uso y la ruta, los tests por ruta y la documentación.
- **Hecho:** `POST /red/carga-inicial/particiones-de-segmentos-de-clase` con `versionId`, `km` y `motivo` (`partirSegmentoDeClase`). Usa los mismos permisos, candados, control de versión leída y forma de guardar que T1-444. Los km menores siguen en el mismo segmento y los mayores pasan a uno nuevo. Deja un registro de auditoría por cada parte y un evento nuevo, `red-ferroviaria.segmento-de-capa-partido`.
- **Qué se parte:** todas las versiones, cada una con su vigencia. Si el segmento tuvo otros km y una versión quedó entera de un lado, va entera a esa parte. El km va adentro de la versión leída y de la última, sin los bordes, y en un tramo del ramal (422 si no).
- **La exigida y su acto:** el valor, la vigencia y el acto o el fundamento de cada clase pasan a las dos partes en `respaldos`. El km del corte queda respaldado por el motivo de la partición. Lo importado del anexo III no tiene acto: lo respalda la fila del anexo, y eso es lo que se conserva.
- **La clase recibida que ya estaba:** la conservan las dos partes con su fundamento. Se cargó para todos los km del segmento, y partirlo no es un relevamiento nuevo (contrato 9.6.7; técnico 26.2.6). Vaciarla dejaría km sin la clase que hay que mantener. La de la parte que es otra se corrige como «mal cargada», con su motivo y sin acto.
- **Con el acta confirmada se rechaza (409 `carga-inicial-cerrada`).** El 9.6.7 sanciona solo lo que empeora respecto del inventario de inicio, y la comparación (`compararConElInventarioDeInicio`) busca cada elemento congelado por su id. Si se partiera después, los km de la parte nueva quedarían afuera de esa comparación. Con un acta registrada y sin confirmar, partir la frena: hay que registrarla otra vez.
- **Por qué no esquiva el acto:** después de partir, mover los km, la vía, el inicio o la exigida de cualquiera de las partes responde 422 sin el acto, y cargar otra exigida en el hueco que deja una parte achicada, también. Con test por la ruta. La base controla la partición aparte: la migración `0023-particion-de-segmentos.sql` admite las partes sin acto solo si dicen lo mismo que la versión partida, cubren todos sus km, conservan el cambio que respalda la exigida y quedan una en el mismo segmento y las demás en uno que nace al partir. Cada km admite una sola parte por partición, así que achicar una en la misma transacción pide el acto, aunque se adelanten los controles o se use otra vez un cambio de partición. Es una segunda barrera: el acto lo controla la aplicación, y la base frena los casos probados, no todo lo que se puede escribir con SQL directo. Quedan dos huecos conocidos, que por las rutas no se alcanzan: una parte colgada de un segmento que nació en otra partición, y un reemplazo hecho dentro de un savepoint, que ya estaba en `0022`. Los dos terminan en una exigida cambiada sin acto. La sesión de revisión los reprodujo en la PR #486 y pidió no cerrarlos: el rol de la aplicación ya puede llegar casi a lo mismo con una baja y un alta desde el día siguiente (T1-444), y más SQL en ese trigger agrega riesgo. La base tampoco comprueba que un acto exista de verdad: solo mira que el cambio lo nombre, igual que en T1-444.
- **Migración 0023:** no toca filas; reemplaza dos funciones de la 0022. Si otra PR toma el mismo número, alcanza con renombrar el archivo y sus menciones en `SPEC.md`, `docs/arquitectura.md`, esta nota y los comentarios; si además cambia `version_de_segmento` o `reemplazo_cubierto`, hay que unir los dos cuerpos.
- **Criterio de la sesión de revisión, 2026-12-25:** las dos partes conservan la recibida; un corte equivocado se parte otra vez; con el acta confirmada no se parte.
- **Límites conocidos:** si el segmento tuvo otros km y en el medio hubo días en que no llegaba al corte, una parte queda con un hueco de días. Lo vigente no cambia, pero correr su inicio a un día del hueco da 422 aunque se traiga el acto, eso frena entera la corrección del inicio de la importación, y la recibida cargada de un lado del hueco no llega al otro. Es raro y queda fijado con un test. Un corte mal puesto no se corre ni se deshace sin acto: se parte otra vez en el km correcto y se le carga a cada parte su clase, y quedan más segmentos de los necesarios, con los mismos valores. Solo se parte la capa de clase. No hay pantalla: igual que las demás cargas de estas capas, va por la ruta. El 409 con el acta confirmada usa el mensaje común de la carga inicial, que habla de un cambio de extensión.
- **Requisitos:** REQ-RED-009 y REQ-RED-022 ya estaban en `hecho`.
- **Asserts cambiados** (los dos se amplían):
  - `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben: exigía 27 y ahora exige esas 27 y la nueva.
  - `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, la lista de cargas y correcciones que frenan la confirmación: el assert es el mismo, y la lista suma la partición.
- **Verificación local:** lint, tipos (con `--workspace-concurrency=1`), límites, trazabilidad, los tests de `modulos/red-ferroviaria`, los de `apps/datos-de-prueba` y los de la red, el acta y la composición en `apps/api` y `apps/worker`, en verde. La corrida completa con cobertura queda para el CI. No se tocó ninguna pantalla y no se corrió e2e.
- **Orden de los tests:** los de la primera entrega se escribieron junto con el código, no antes. Se comprobó que fallan partiendo solo la última versión, sacando de la base el control de las partes y dejando partir con el acta confirmada.
- **Revisión:** en esta sesión no había herramienta para lanzar revisores aparte. Los roles de código y de seguridad los aplicó el mismo agente que escribió el cambio: la mirada independiente vino después, en la PR #486. Encontró que la base dejaba que otro segmento, sin exigida, se quedara con los km, y que se achicara una parte en la misma transacción (las dos solo con SQL directo); se corrigieron con tests que antes fallaban. También el punto de `SPEC.md` que todavía pedía el acto y el hueco de días, que queda como límite conocido.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede partir en un km un segmento de clase de vía, en una sola operación y con motivo, para cargar después la Clase de Vía recibida de cada parte. Las dos partes conservan la clase exigida, sus fechas y el acto o el fundamento que la respalda, y no se pide un acto nuevo. Se parte toda la historia del segmento, no solo lo que rige hoy, y la versión entera queda guardada. Con el Acta de TdP confirmada ya no se puede partir.
  Asserts cambiados: en `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista de rutas que escriben exigía 27 y ahora exige esas 27 y la nueva; en `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, la lista de cargas que frenan la confirmación del acta suma la partición, y lo que se exige de cada una es igual.
- **Por qué es sensible:** La Clase de Vía recibida es la que hay que mantener los dos primeros años (contrato 9.6.7) y queda congelada con el acta. Esta es la única operación que cambia los km de un segmento con clase exigida sin un acto de la Autoridad de Control.
- **Qué mirar:** Si el segmento ya tenía su clase recibida, las dos partes la conservan hasta que alguien corrija la que es otra: ¿está bien así, o partir tiene que obligar a cargar las dos? Un corte puesto en un km equivocado no se corre sin un acto, aunque la exigida sea la misma de los dos lados: se parte otra vez en el km correcto. ¿Alcanza? Y después de confirmar el acta no se puede partir, aunque un relevamiento posterior muestre que había dos clases: ¿es lo que se quiere?
- **Si está mal:** Una parte podría congelarse con la clase recibida de la otra. La clase recibida vigente, que es la que hay que mantener los dos primeros años, se corrige con su motivo, también después del acta. El acta congelada no se edita: ese valor equivocado queda como prueba de cómo se recibió la vía. La comparación con el inventario de inicio que hace el sistema usa la clase actual, no la recibida.
