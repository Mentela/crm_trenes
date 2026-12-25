---
id: T1-458
titulo: Bienes: prioridad alta: sin la lectura del acta de la red no se congela el inventario
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-454, T1-457]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md) deja opcional la lectura del acta de la red, para no romper la API ni los datos de prueba mientras se conecta. Una vez conectada en los dos ([T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md) y [T1-457](T1-457-datos-de-prueba-prioridad-alta-pasar-el-acta-de-la-red-al-congelar-bienes.md)), su falta tiene que frenar: si no, un armado sin ella congelaría sin comparar y nadie se enteraría. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Sin la lectura, congelar el inventario inicial responde 503 y no congela nada, como la confirmación del acta en la red. Con test.
- Si la lectura falla, tampoco congela: el error sale como error y no como «la red no tiene acta».
- Los tests que congelan sin la lectura pasan a recibirla, sin asserts más débiles. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; ADR 0009; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** los dos congelados no tienen vuelta atrás.
- Pedida por la sesión de revisión en la PR #465, 2026-12-24. Va en una tarea aparte de T1-432 porque hacerlo ahí rompería la carga de datos de prueba, que es de otro módulo.
- **Plan seguido:** primero los tests por ruta; después el 503 en `exigirActaDeLaRed`, el único lugar por el que pasan los tres caminos (congelar en un paso, pedir y confirmar); por último la documentación de las rutas y `SPEC.md`.
- **Hecha (2026-12-25, corrida autónoma).** Sin la lectura, los tres caminos responden 503 `acta-de-la-red-sin-conexion`. Si la lectura falla, responden 500, sin la tabla ni el mensaje original. En los dos casos no se guarda nada: ni el inventario, ni el pedido, ni auditoría, ni eventos. El pedido que se quiso confirmar sigue abierto y se puede confirmar cuando la lectura anda.
- **Los permisos van primero:** quien no tiene alcance sobre la línea recibe su 404, y quien pidió y quiere confirmar, su 403.
- **Solo `null` dice que la red no tiene acta.** Una lectura que no devuelve nada (`undefined`) antes se tomaba como que no había acta; ahora da error y no congela.
- **Rechazar, retirar, mirar y listar pedidos no necesitan la lectura** y siguen andando sin ella. Rechazar y retirar tienen test; mirar y listar no se probaron sin ella.
- **Tests vistos en rojo.** Antes del cambio, `src/http/sinElActaDeLaRed.test.ts` (por ruta, con `crm_app`) falló en los tres caminos sin la lectura, con 201, 201 y 200, y en el OpenAPI. Los de la lectura que falla ya pasaban, porque el error ya salía. Se comprobó que sirven tragándose el error en el código: congelar, pedir y confirmar dan rojo. Con el detalle interno en la respuesta y con `undefined` tomado como `null`, también dan rojo.
- **Tests existentes:** no cambió ningún assert. Los que congelan sin nombrar la red ahora reciben, desde `src/entorno.test-utils.ts`, una lectura de una red que todavía no confirmó su acta.
- **Quién arma el módulo sin la lectura:** en la API y en los datos de prueba, nadie: las dos la pasan. El worker no arma las rutas. Tres tests de `apps/api` la omiten (`limiteDeSubidasDeLaConstatacion`, `topeDeCuerposGrandes` y `topesAntesDeParsear`) y no congelan bienes: siguen en verde sin tocarlos.
- **La lectura sigue opcional en el tipo**, como la de bienes en la red: hacerla obligatoria obligaba a tocar esos tres tests, que son de otro módulo. Un armado sin ella compila y arranca, y se nota recién con el 503.
- **Sin hacer:** el comentario de `apps/api/src/registro.ts` que dice que sin la lectura «congelaría sin comparar (T1-458)» quedó viejo. No se tocó por ser de otro módulo.
- **Verificación local:** lint, tipos, límites y trazabilidad de todo el repo; los tests de `modulos/bienes` y `apps/datos-de-prueba` completos, y siete archivos de `apps/api`: los que congelan bienes y los que arman el módulo. La corrida completa queda para el CI.
- **Revisión:** la hizo la misma sesión con los criterios de los revisores de código y de seguridad, porque no tenía cómo lanzar subagentes. **No es una revisión en contexto limpio.** Sin problemas pendientes.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** si el sistema no puede leer el Acta de Toma de Posesión de la red, ya no deja congelar el inventario inicial de bienes. Vale para congelar en un solo paso, para pedirlo y para que otra persona lo confirme. Responde un error y no guarda nada; un pedido que ya estaba abierto sigue abierto. Antes, si esa lectura no estaba conectada, congelaba sin comparar y sin avisar. En la aplicación y en los datos de prueba la lectura ya está conectada, así que ahí no cambia nada mientras funcione. No se cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** el congelado no tiene vuelta atrás, y con la fecha del acta empiezan los dos años de la línea de base (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** si el día de la toma de posesión el sistema no puede leer el acta de la red, no se puede congelar el inventario por ningún camino hasta que se arregle. ¿Está bien frenar ahí, en vez de congelar sin comparar?
- **Si está mal:** si frena de más, el inventario no se congela hasta arreglar la lectura; no se pierde nada, y los pedidos abiertos se pueden confirmar después, o rechazar y retirar mientras tanto. Si deja pasar un armado sin la lectura, el inventario se podría congelar con un acta distinta de la de la red sin que nadie se entere, y eso no se deshace desde la aplicación: la base rechaza cambiarlo o borrarlo.
