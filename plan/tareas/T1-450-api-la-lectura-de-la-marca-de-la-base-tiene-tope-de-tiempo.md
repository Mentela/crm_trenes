---
id: T1-450
titulo: API: la lectura de la marca de la base tiene tope de tiempo
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-386]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Al arrancar, la API lee la marca `datos_de_prueba.marca` sin tope: con la tabla bloqueada o una base que no contesta, el arranque queda esperando sin decir por qué. El worker ya lo resuelve ([T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md)).

## Criterio de aceptación

- La lectura tiene tope al conectar, en la consulta y del lado de la API, con los mismos valores que el worker. Con la tabla bloqueada o una base que no contesta, la API no arranca y sale con error, con test.
- Ese error es distinto del de una marca ausente, pide no crear la marca y no lleva datos de la conexión.
- Las demás reglas de la marca no cambian, y sus tests tampoco.
- `apps/api/README.md` dice que `crm_worker` lee la marca con los permisos de `crm_app`, por ser su miembro, y que el worker aplica las mismas reglas. `pnpm verificar` en verde.

## Fuentes

- Técnico 9.1.4; REQ-PLA-003; ADR 0018.

## Notas

- **Sensible:** arranque de la API en producción. Prioridad alta en la revisión final, como todo lo que es de operación.
- Propuesta en [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md) (PR #462), 2026-12-24. Que las tres lecturas de la marca (API, worker y eventos) salgan de un mismo lugar toca tres paquetes: queda en el [handoff](../handoff-cierre.md), sección e.
- **Plan:** (1) tests de los casos nuevos en `apps/api/src/arranque.test.ts`; (2) una sola lectura con tope en `apps/api/src/marcaDeProduccion.ts`, que usan los dos modos; (3) `apps/api/README.md` y una línea en `docs/arquitectura.md`.
- **Hecho (2026-12-25).** La API lee la marca en una conexión aparte, con los topes del worker: 3 s la consulta en la base, y 5 s conectarse y cada consulta del lado de la API. Si no la puede leer por algo que no es de la marca (tabla bloqueada, base que no contesta, conexión rechazada), no arranca en ningún modo, con `MarcaSinRespuesta`. El error dice que la marca puede no faltar, pide no crearla ni cambiarla y lleva solo el código, sin usuario, clave ni servidor.
- **Lo que cambia además del tope:** en producción ese caso ya frenaba el arranque, con `BaseSinMarcaDeProduccion`; ahora es otro error. Fuera de producción salía el error original de la conexión; ahora sale el mismo que en producción.
- **Tests:** siete nuevos. En producción, con el proceso real: tabla bloqueada, base que acepta la conexión y no contesta, y base que calla al llegar la consulta. En los dos modos: el error de una conexión rechazada y el de una URL mal formada. Fuera de producción: tabla bloqueada, sin migrar; y una base que no da el SSL que pide la URL, que no se informa como falta de respuesta (corrección de la revisión). Ningún test ni assert existente cambió. Los siete se vieron en rojo; sin el tope del lado de la API, el de la base que calla en la consulta vuelve a colgarse.
- **Verificación:** lint, tipos, límites y trazabilidad en verde; vitest en `apps/api`, 212 tests en verde. La corrida completa con cobertura queda para el CI.
- **Revisión:** la hizo el mismo agente que implementó, con los roles de código y de seguridad del plugin, porque en la sesión no se podían lanzar subagentes. Después, los dos revisores del plugin en contexto limpio encontraron solo el mensaje de los errores sin código, ya corregido.
- **Sin cubrir:** el tope es solo de la lectura de la marca. Lo que sigue en el arranque (mirar las migraciones pendientes, migrar fuera de producción, evaluar el STC) no cambió.
- **Tarea propuesta, en `apps/worker`:** en `marcaDeProduccion.test.ts`, el intermediario de `conBaseQueCalla` lee el destino de la misma `URL` a la que después le cambia el puerto, así que se conecta a sí mismo. El caso «deja de contestar en la consulta» termina por el tope de conexión y no prueba el de la consulta. En la API se corrigió la copia y el test comprueba que la consulta llega.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base. Es el más cercano: no hay un tema para el arranque de la API.
- **Prioridad:** alta
- **Qué cambió:** al arrancar, la API espera como mucho unos segundos para leer la marca de la base (tabla `datos_de_prueba.marca`). Si la tabla está bloqueada o la base no contesta, no arranca, sale con error y pide no crear la marca. Antes, con la tabla bloqueada, esperaba sin límite y sin decir por qué. Las demás reglas de la marca no cambiaron, y ningún assert existente tampoco.
- **Por qué es sensible:** es el arranque de la API en producción. Una base que tarda más que el tope en contestar ahora impide arrancar, donde antes la API podía esperar y seguir. La marca evita que producción abra una base con accidentes ficticios (técnico 9.1.4, REQ-PLA-003).
- **Qué mirar:** ¿el despliegue vuelve a levantar la API cuando sale con error, por ejemplo si arranca antes de que la base esté lista para contestar?
- **Si está mal:** la API sale con 1 y el error dice que no pudo leer la marca. Se revisa que la base responda y que nadie tenga bloqueada la tabla, y se vuelve a levantar. No se crea ni se cambia la marca.
