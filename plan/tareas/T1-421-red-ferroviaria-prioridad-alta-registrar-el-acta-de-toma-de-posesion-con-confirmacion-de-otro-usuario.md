---
id: T1-421
titulo: Red ferroviaria: prioridad alta: registrar el Acta de Toma de Posesión, con confirmación de otro usuario
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

El Acta de TdP congela la red de la línea y cierra su carga inicial ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)). Existe `registrarActaDeTdP`, pero ninguna ruta lo llama: hoy la carga inicial de una línea no se cierra desde la aplicación. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- La registra el rol `concesionario` con alcance sobre la línea entera, y la confirma **otro** usuario del concesionario con el mismo alcance. La AC, la CNRT y los demás roles solo leen (403).
- Quien registra no confirma: 403, y también lo impide la base, con test. Sin confirmar, no se congela nada ni se cierra la carga inicial, y se ve como pendiente.
- Lleva la fecha, la referencia y el PDF del acta firmada, con su huella. Sin acta, 422; con fecha posterior a hoy, 422.
- Antes de confirmar se ve qué se va a congelar: cantidades por tipo, filas observadas y datos «sin dato».
- Si entre el registro y la confirmación cambió la red de la línea, 409: se registra de nuevo.
- La fecha y la referencia coinciden con las del inventario inicial de `bienes` de esa línea (`fechaDelActa`, `referenciaDelActa`), si ya está congelado. Si no, 409. La lectura entre módulos sigue el patrón del ADR 0009; si hace falta otra cosa, ADR en `Propuesta` y tarea `bloqueada`.
- Dos confirmaciones a la vez: una sola congela, con test. Una carga inicial que corre a la vez que la confirmación no entra después del congelado.
- Al confirmar, la carga inicial de esa línea responde 409 y la de las otras sigue abierta.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1 y contrato 5.4.1 (el acta la firman el Concesionario, el Concedente y BCyL); contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** congela la línea de base de los dos primeros años y no tiene vuelta atrás.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. Lleva la misma separación de funciones que [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md).
- El caso inverso, `bienes` congelado después con otra fecha u otra referencia, es de ese módulo: va en [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md).
- **Plan seguido:** migración `0020-actas-de-tdp.sql`; reglas puras en `src/dominio/actaDeTdP.ts`; casos de uso en `src/aplicacion/actaDeTdP.ts`, que congela con el `registrarActaDeTdP` que ya existía; seis rutas en `src/http/actaDeTdP.ts`; tests por ruta (`src/http/actaDeTdP.test.ts`) y de la base (`src/db/actaDeTdP.test.ts`).
- **Hecha (2026-12-24, corrida autónoma), con la confirmación apagada hasta la tarea de abajo.**
  - Una persona registra el acta con su PDF y queda pendiente; otra la confirma y se congela la red; o se descarta con motivo (la rechaza otra persona o la retira quien la registró), queda guardada y se puede registrar otra. Antes de confirmar se ve qué se congela y se puede abrir el PDF.
  - **Qué cuenta como cambio de la red:** todo lo que entra por la carga inicial o por una corrección y rige el día del acta. Se comparan dos huellas, tomadas con el candado que comparten la carga inicial y las correcciones (`corregir()` no lo tomaba; ahora sí). Lo que rige desde una fecha posterior al acta no la frena. No cuentan jurisdicciones, zonas, desvíos ni otros activos, que hoy no tienen ruta. El detalle está en `SPEC.md`.
  - La base también exige otra persona, y ni la API ni el worker pueden congelar una línea sin un acta pendiente de otra persona. Los tests encontraron dos huecos que se corrigieron: un espacio delante del id hacía pasar a la misma persona por otra, y la regla no alcanzaba al worker.
  - El evento `inventario-de-inicio-congelado` ya no lleva `autor`. Nadie lo consumía y ninguna ruta lo publicaba, por eso sigue en la versión 1.
- **Falta para poder confirmar (tarea propuesta, prioridad alta, antes de la primera TdP):** la confirmación necesita leer el acta del inventario inicial de `bienes`. `@crm/bienes` ya depende de `@crm/red-ferroviaria`, así que la red declara el puerto `LeerActaDeBienes` en `contratos.ts` y lo implementa la composición (ADR 0009 §2). **Mientras no esté, toda confirmación en la aplicación real responde 503 y no congela nada.** Son dos tareas, una por módulo:
  1. `modulos/bienes`: exportar una lectura que, por empresa y línea, devuelva `{ fechaDelActa, referenciaDelActa }` del inventario inicial congelado o `null`, con la conexión que recibe, y su test con `crm_app`.
  2. `apps/api` (depende de la anterior): en `src/registro.ts`, pasarle a `crearPluginDeRedFerroviaria` esa lectura como `actaDeBienes`, y `tamanoMaximoDeArchivo`; sumar `POST /red/actas-de-tdp` a la lista exacta de `src/topeDeCuerposGrandes.test.ts`; con un test que registre y confirme un acta por la API armada, con bienes congelado con la misma acta (201) y con otra (409).
- **Sin cumplir o sin probar:**
  - Hasta la tarea de `apps/api`, el PDF no puede pasar de unos 750 KB (el cuerpo queda en 1 MiB; más grande, 413). Subirlo acá cambiaba la lista exacta de cuerpos grandes de `apps/api`, que esta tarea no puede tocar.
  - La comparación con bienes se probó con un puerto de prueba, no con el módulo real.
  - Si `bienes` congela a la vez que se confirma el acta de la red, ninguno ve al otro: el control del lado de bienes es T1-432, y las dos tareas tienen que compartir un candado para cerrar esa carrera.
  - Un PDF que se subió y quedó sin acta (falló la base después) no se borra ni se concilia solo: se encuentra en la auditoría por `subir-pdf-del-acta-de-tdp`.
  - No hay pantalla: son solo rutas.
  - REQ-RED-022 ya estaba en `hecho` y no se tocó; por HTTP no se cumple entero hasta la tarea de arriba.
- **Correcciones de la revisión de la PR #456 (2026-12-24):**
  - Si el worker daba de baja un paso a nivel entre las dos lecturas de la confirmación, la base rechazaba congelar y salía un 500. Ahora la huella se compara antes de insertar y responde 409 `red-cambiada`; no se congela nada y el acta sigue pendiente. El trigger no cambió.
  - Pedir el enlace al PDF del acta queda en la auditoría (quién, qué archivo y hasta cuándo vale; nunca el enlace). Si no se puede auditar, no se entrega. Mirar el acta o el listado, que no traen nombres, no se audita.
  - Repetir una importación que no cambia nada invalidaba el acta pendiente y contaba dos veces sus filas observadas en lo que se muestra antes de confirmar. Ahora cada archivo cuenta una vez, por su última importación, y el total no depende de la página de 500.
- **Tests existentes que cambiaron:** ver «Para la revisión final».
- **Revisión:** la hizo la misma sesión con los criterios de los revisores de código y de seguridad, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio. La sesión principal corrió después los revisores del plugin en contexto limpio, dos veces: ningún hallazgo crítico ni alto, y los medios quedaron corregidos (son las correcciones de arriba).

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** el Acta de Toma de Posesión de una línea se registra con su fecha, su referencia y el PDF firmado, y queda pendiente hasta que la confirma otra persona del concesionario. Al confirmarla se congela la red de la línea y se cierra su carga inicial. Cada vez que alguien del concesionario pide el enlace al PDF firmado, que nombra a quienes firmaron, queda registrado quién fue. Hoy la confirmación responde 503 en la aplicación, porque falta conectar la lectura del acta de bienes, y el PDF no puede pasar de unos 750 KB.
  Tests existentes que cambiaron: en `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, el test del OpenAPI exigía la lista exacta de rutas que escriben y siete respuestas en cada una; ahora exige la misma lista más las tres rutas del acta, y en el registro y la confirmación, además, las respuestas del PDF y del almacén, sin mirar el orden. En `modulos/red-ferroviaria/src/http/rutas.test.ts`, la lista exacta de rutas de lectura pasa de once a catorce.
  En `modulos/red-ferroviaria/src/db/inventarioDeInicio.test.ts` y `modulos/red-ferroviaria/src/db/conformidades.test.ts` no cambió ningún assert: los inventarios de ejemplo los inserta el dueño de la base y no la aplicación, que ya no puede congelar sin un acta pendiente.
- **Por qué es sensible:** congela la línea de base de los dos primeros años, contra la que se mide si algo empeoró, y no tiene vuelta atrás (contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7).
- **Qué mirar:** ¿está bien que un cambio que empieza a regir después de la fecha del acta no frene la confirmación, y que cualquier otro cambio en la red de la línea obligue a registrar el acta de nuevo?
- **Si está mal:** antes de confirmar no se pierde nada: el acta pendiente se descarta con motivo y se registra otra. Una vez confirmada, la red congelada y el cierre de la carga de esa línea no se pueden deshacer desde la aplicación.
