---
id: T1-475
titulo: Red ferroviaria: extender un segmento con una suba pide el acto
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-444]
requisitos: [REQ-RED-008, REQ-RED-010]
requiere_humano: true
---

## Objetivo

[T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md) pide un acto para toda suba de velocidad o de carga por eje. Queda un caso sin cubrir: extender como «mal cargado» un segmento que ya tenía una suba la lleva a km nuevos sin acto, y ese valor queda respaldado por un acto que no los nombra. Además, si una fila del anexo III se rechaza por una sola capa, el mensaje manda a cargarla por segmento, y la fila entera no se puede cargar así. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Si lo que se extiende, o lo que cambia de vía, trae una suba entre sus versiones, la corrección pide el acto. Caso visto: km 0 a 1, 30 km/h desde 2020 y 60 desde 2022 con acto; «mal cargado» con `kmHasta` 200. También de vía ascendente a única.
- Extender un segmento sin subas sigue sin pedir acto donde nunca hubo otro valor, como hoy.
- El rechazo de una fila del anexo III por una sola capa dice cómo seguir: volver a importar la fila con esa celda vacía y cargar esa capa por segmento, con su acto. Lo dicen también la SPEC y la descripción de la ruta.
- La SPEC deja de decir que toda suba pide un acto si queda algún caso afuera.
- El test «si no se puede leer da error, nunca null» de [T1-453](T1-453-red-ferroviaria-prioridad-alta-exportar-el-acta-confirmada-con-su-candado.md) hace fallar la lectura del acta y no la sentencia anterior: por ejemplo, quitándole a `crm_app` el permiso sobre `actas_de_tdp` en la base del test.
- Tests vistos en rojo, por la ruta y en el dominio. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 9.6.7; anexo IV 5.2; REQ-RED-008 y REQ-RED-010.

## Notas

- **Sensible:** subir la velocidad sin cumplir los requisitos tiene multa. Prioridad media.
- Pedida por la sesión de revisión en la PR #467, 2026-12-25.
- **Plan y resultado (2026-12-25):** primero los tests del dominio y por la ruta, en rojo; después la regla pura, el informe del anexo III y la documentación. No hay ruta, tabla ni migración nueva.
- **La regla:** extender un segmento, o cambiarlo de vía, pide el acto si lleva ahí un valor mayor que otro que ese segmento ya había dicho antes de subir. Vale para la velocidad y la carga por eje, y se suma a las de T1-444: ninguna se quitó. Está en `llevaUnaSuba` (`modulos/red-ferroviaria/src/dominio/correccionDeCapas.ts`). El 422 dice que el segmento trae una suba.
- **Qué cuenta como suba:** la que se ve entre las versiones que valen y también la que entró corrigiendo un valor mal cargado, que deja una sola versión. Si no, alcanzaba con corregir primero la versión de antes para que la suba dejara de verse. Bajar no cuenta. Para saberlo se mira todo lo que se cargó en el segmento, en orden.
- **La suba repartida en dos segmentos (sesión de revisión, PR #497):** si uno se achica y otro ocupa esos km diciendo más, el alta del segundo pide un acto que nombra solo esos km. Extender ese segundo, o cambiarlo de vía, ahora también lo pide. Cuenta lo que otro segmento dijo antes en los mismos km, vía y días, si es menor. Tener un acto no alcanza para que sea una suba: el primer valor donde nunca hubo otro se extiende como `mal-cargado` con el motivo solo.
- **De una vía a la otra:** con una suba, pasar de única a una sola vía también lo pide, aunque no llegue a una vía nueva. Es lo que dice el criterio («lo que cambia de vía») y lo que T1-444 ya hacía al cambiar de vía desde un día.
- **No se esquiva en dos pasos, con test por la ruta con `crm_app`:** achicar y volver a extender, achicar y extender el vecino sobre esos km, cambiar a la otra vía y volver, bajar la suba para extender y volver a subirla, y correr el inicio para atrás para que la suba no se vea. Un test del dominio recorre las secuencias de hasta tres correcciones sin acto y controla que fuera de los km y la vía del acto nunca se lea el valor subido.
- **Partir:** solo se parten los segmentos de clase, así que no hay partes de velocidad ni de carga por eje. Partir uno al que un acto le cambió la exigida sigue sin pedir acto. Extender después una parte sobre la otra, o a km nuevos, lo pide. Eso ya era así desde T1-468 y ahora tiene test.
- **Anexo III:** el informe dice qué celdas dejar vacías para volver a importar la fila, y que esa capa se carga por segmento, con su acto. En la clase van vacías las dos celdas, la actual y la exigida: son un solo segmento, y si entra la actual, la exigida ya no se puede cargar por segmento en esos km. Si la fila no trae otra capa, dice que va directo por segmento. El test sigue esos pasos y comprueba que entra todo.
- **Qué exige la base y qué solo la aplicación:** esta regla la exige solo la aplicación. La base sigue exigiendo el acto para la clase exigida (migraciones 0022 y 0023) y no controla la velocidad ni la carga por eje: con SQL directo se pueden extender sin acto. No hizo falta una migración.
- **Límites conocidos:** el primer valor en km donde nunca hubo otro no se compara con nada, tampoco con el segmento de al lado: en lugar de extender se puede dar de alta otro segmento con el valor alto, con su fundamento y sin acto. Ya era así en T1-444, y lo dice la SPEC. La diferencia es que ese segmento no queda respaldado por un acto ajeno. Quien corrigió con un acto un error de tipeo (3 en lugar de 30) tiene que indicarlo otra vez si después extiende ese segmento. El sistema no comprueba que el acto exista ni que nombre esos km.
- **Asserts cambiados:** uno. En `modulos/red-ferroviaria/src/consultasDelActa.test.ts`, «si no se puede leer da error, nunca null»: antes hacía fallar una sentencia anterior, dejaba la transacción abortada y exigía el error `25P02`, así que no llegaba a leer el acta. Ahora le quita a `crm_app` el permiso sobre `actas_de_tdp` en la base del test y exige el error `42501` de esa tabla. Exige lo mismo, que falle y no dé `null`, pero en la lectura del acta; después devuelve el permiso y comprueba que se lee.
- **Un test existente cambió por dentro, sin cambiar lo que exige:** en `modulos/red-ferroviaria/src/dominio/correccionDeCapas.test.ts`, la función que imita el guardado le pasa a la regla todo lo que dijeron ese segmento y los demás, como hace la aplicación, y guarda la vía.
- **Rojo:** 18 casos fallaban antes del cambio: en el dominio, extender, cambiar de vía, la suba que ya no se ve y las secuencias; por la ruta, los tres primeros y los del anexo III. Los de achicar y volver a extender, extender el vecino, bajar y volver a subir, y partir ya pasaban, porque los cubrían T1-444 y T1-468. El de la lectura del acta pasaba con el código actual: se vio fallar haciendo que la función devolviera `null` ante un error.
- **Rojo de la suba en dos segmentos:** por la ruta fallaban los cuatro casos, dos por capa, antes del cambio. En el dominio se vieron en rojo sacando la regla y sacando el control de los km y la vía.
- **Requisitos:** REQ-RED-008 ya estaba en `hecho`. REQ-RED-010 sigue `pendiente`: faltan el RTV y las precauciones de BOL, como dejó anotado T1-444.
- **Verificación local:** lint, tipos (con `--workspace-concurrency=1`), límites, trazabilidad, los tests de `modulos/red-ferroviaria` y los de `apps/` que usan la red, más el de OpenAPI, en verde. La corrida completa con cobertura queda para el CI. No se tocó ninguna pantalla y no se corrió e2e.
- **Revisión:** la primera la hizo el mismo agente que escribió el cambio. Después la miraron dos revisores en contexto limpio, de código y de seguridad, sin hallazgos. La sesión de revisión encontró después la suba repartida en dos segmentos y una frase falsa en la SPEC, y se corrigieron.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** Un segmento de vía al que un acto le subió la velocidad o la carga por eje ya no se puede llevar a más km, ni cambiar de vía, declarándolo «mal cargado» y sin otro acto. Vale también si la suba entró corrigiendo un error de carga, o si se repartió entre dos segmentos: uno se achicó y otro ocupó esos km con más. Extender como «mal cargado» un segmento sin subas, donde nunca hubo otro valor, sigue llevando solo el motivo. Además, cuando una fila del anexo III se rechaza porque una capa pide un acto, el informe dice qué celdas dejar vacías para volver a importarla y que esa capa se carga aparte, con su acto.
  Asserts cambiados: en `modulos/red-ferroviaria/src/consultasDelActa.test.ts`, el test «si no se puede leer da error, nunca null» exigía el error de una transacción ya abortada, sin llegar a leer el acta; ahora le quita a la aplicación el permiso para leerla y exige el error de esa lectura.
- **Por qué es sensible:** Subir la velocidad sin cumplir los requisitos tiene multa (anexo IV 5.2). La velocidad y la carga por eje se congelan con el Acta de TdP, y contra lo congelado se mide después si la vía empeoró.
- **Qué mirar:** Quien corrigió con un acto un error de tipeo, 3 en lugar de 30, tiene que indicarlo otra vez si después extiende ese segmento: ¿está bien? Y en km sin ningún dato, dar de alta un segmento nuevo con una velocidad mayor que la del de al lado sigue entrando con un fundamento y sin acto: ¿alcanza, o ahí también tiene que pedirse?
- **Si está mal:** Una velocidad o una carga por eje mayor podría figurar en km que el acto no nombra, y las consultas de la red la darían como la que rige. Si pasa antes del Acta de TdP, queda en el inventario congelado, que no se edita; y si después se baja el valor, la comparación con ese inventario muestra un empeoramiento que no hubo, salvo que lo haya corregido el informe inicial. Si la regla pide de más, una corrección se rechaza hasta indicar un acto, y no se pierde nada de lo cargado.
