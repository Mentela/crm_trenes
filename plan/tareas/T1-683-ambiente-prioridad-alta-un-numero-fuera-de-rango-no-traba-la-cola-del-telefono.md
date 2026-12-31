---
id: T1-683
titulo: Ambiente: prioridad alta: un número fuera de rango no traba la cola del teléfono
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-665]
requisitos: []
requiere_humano: true
---

## Objetivo

Un pasivo con una extensión de 0,004 o de 12345678901 pasa los controles de la pantalla y de la API, pero no entra en su columna (`numeric(12, 2)`, mayor que cero). El servidor contesta 500 siempre. La cola del teléfono lo toma como una falla pasajera y se detiene ahí: **no sale nada de lo cargado después**. La única salida es cerrar la sesión, y eso borra lo pendiente. Ya pasaba antes de la PR #668.

## Criterio de aceptación

- La pantalla y la API controlan el rango y los decimales de la extensión, con el mismo criterio que la columna. Fuera de eso, la API contesta 422 y dice qué campo es (tests por ruta con 0,004 y 12345678901, en el alta y en la corrección).
- No se redondea en silencio: se le dice a la persona cuántos decimales admite.
- Se revisan los demás números de un punto y de un pasivo contra su columna, también los km (`numeric(9, 3)`), con un test en el borde de cada uno.
- **Con la cola real del teléfono, el envío malo queda rechazado, con su motivo, y el siguiente sale** (test).
- Lo que ya estaba guardado se sigue pudiendo leer y corregir.
- Los otros flujos de ambiente que guardan números (residuos, inspecciones, incidentes) se miran. Si alguno tiene el mismo problema, se arregla acá o se dice en la nota.
- OpenAPI y `SPEC.md` al día. La pantalla pasa por el flujo de pantallas del repo, con su test e2e.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003
- `modulos/ambiente/src/dominio/lineaDeBase.ts` y `src/http/esquemas.ts`; las migraciones 0002, 0005 y 0009
- `plataforma/ui/src/sinConexion/cola.ts` (qué da por rechazado y con qué se detiene)

## Notas

- **Sensible, prioridad alta, antes de usar la carga sin conexión en el campo.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Que la cola no se detenga para siempre con un 500 que se repite es de `plataforma/ui`: si hace falta, se propone en la nota.
- Pedida por la sesión de revisión al leer la PR #668, 2026-12-31. No la frenó.

### Cómo quedó

**Reproducido primero, con la cola real contra las rutas reales** (`src/http/colaDelTelefono.test.ts`, sin tocar `cola.ts`). Con el código anterior, un pasivo de 0,004 o de 12345678901 daba 500 y la cola quedaba en `enviados: 0, rechazados: 0, pendientes: 2, detenido: "servidor"`. Dos causas distintas: 0,004 se redondea a 0,00 y choca con el control «mayor que cero» de la tabla; 12345678901 desborda la columna. Había además un redondeo callado: 12,345 y 0,1 + 0,2 de extensión, y un km de 5,2500000001, se guardaban con otro valor y un 201.

**La regla está una sola vez**, en `src/dominio/numeros.ts`, para la pantalla y la API. `src/db/numeros.test.ts` lee `information_schema` y las restricciones de la base y falla si una columna `numeric` del módulo no coincide con su regla, o si aparece una sin regla.

- **Método exacto:** se cuentan los dígitos en el texto del número, el mismo que recibe la base. No se multiplica: 4,35 × 100 da 434,99999999999994 y se rechazaría un número bueno.
- **Límite:** un JSON con más dígitos de los que guarda un número de JavaScript (unos 17) ya llega recortado a la API. La pantalla cuenta lo que se escribió, así que ahí no pasa.
- **En la pantalla, «1.500» ahora se rechaza.** Antes pasaba por 1,5 sin avisar. El campo aclara que no lleva punto para los miles.
- **Un km con punto para los miles no se rechaza:** «1.086» se manda como km 1,086, porque tres decimales es un km válido y no hay forma de saber qué quiso decir la persona. Los campos de km ahora aclaran que no llevan punto para los miles. Si el km queda fuera del ramal, lo rechaza la API; si no, queda mal ubicado hasta que alguien lo corrija.

**Lo que ya está en los teléfonos:**

- Un envío cargado antes con un número que no entra queda rechazado con su motivo, y el siguiente sale.
- Hasta ahora, con un rechazado la persona solo podía leer el motivo y descartarlo: no veía el número que había cargado y perdía las fotos. Sacarlas de nuevo cambia la fecha, y después de la toma de posesión ya no sirven. Por eso se agregó **«Corregir»**: abre la captura con lo cargado y las mismas fotos, con su hora y su posición. El rechazado sale de la lista recién cuando el corregido quedó guardado, en el servidor o en la cola.
- «Corregir» sirve para cualquier rechazo de un punto o un pasivo, no solo el de un número. El corregido es un envío nuevo, con otra clave.
- El reintento de un envío **ya guardado** contesta como antes, aunque sus números no cumplan la regla: por eso los números se controlan dentro de `controlar`, después de buscar el envío. No cambió `aplicacion/envios.ts` ni lo que se sella.
- Si un envío había quedado anotado con sus fotos subidas y sin guardar, esas fotos siguen anotadas y el corregido las sube otra vez.

**«Corregir» con una captura sin guardar** (pedido al leer la PR #680). «Corregir» recarga la página y está debajo del formulario: con una captura a medio cargar se perdían los datos y las fotos sin aviso.

- Ahora pregunta antes: «Hay una captura sin guardar. Si abrís «…», se pierden los datos y las fotos que cargaste, y al sacarlas de nuevo cambia su hora. ¿Abrirlo igual?». Si dice que no, queda todo como estaba.
- Usa la confirmación del navegador, como la web al cerrar la sesión con envíos pendientes (`apps/web/src/pwa/cierre.ts`): funciona con teclado y lector de pantalla, y devuelve el foco al enlace. «Descartar» no servía de modelo: hoy borra sin preguntar.
- Sin nada cargado, o si se borró lo cargado, abre directo. Al corregir otro registro, pregunta solo si se cambió algo.
- Las pestañas, «Volver al relevamiento» y recargar la página pierden igual lo no guardado, como antes de esta tarea. No se tocaron.
- Después de guardar un corregido, la captura siguiente vuelve a la fecha de hoy. Entre capturas nuevas la fecha se conserva, como antes.

**Si la ubicación del rechazado ya no está en el alcance de la persona** (pedido al leer la PR #680; contrato 7.2.10.2). Caso: un punto cargado sin señal en san-martin/sm1, le cambian el alcance a belgrano/c3 y el envío vuelve con 404. Al abrir «Corregir», la lista mostraba «Belgrano» y «Ramal c3», pero se volvía a mandar san-martin/sm1: el mismo rechazo, y con una sola opción no había cómo cambiarla.

- La línea o el ramal que ya no está en el alcance queda sin elegir, con el motivo al lado: «Ya no tenés asignado el ramal sm1. Puede que ya se haya guardado: elegí otro ramal solo si el que cargaste estaba mal; si no, descartá este registro.» No se guarda hasta que la persona elige.
- Dice «puede que ya se haya guardado» porque el teléfono no lo sabe: el original pudo llegar al servidor y perderse la respuesta. Cargarlo con otro ramal dejaría dos registros de lo mismo. Con la línea pasa igual y dice lo mismo.
- Lo que se muestra, se controla y se manda sale de un solo lugar (`segunElAlcance`, en `src/web/modelo.ts`). Vale también para una captura nueva si el alcance cambia con la pantalla abierta: tenía el mismo problema.
- Con todos los ramales permitidos, el ramal se escribe y se lee tal cual: solo se controla la línea.
- Los otros `select`: el tipo de pasivo es el único y no tiene el problema (siempre ofrece «Elegí el tipo» y un valor fuera del catálogo no se guarda). Quedó con su test.
- Si la ubicación sigue en el alcance, nada cambia.

**Los otros números del módulo:** tenían el mismo problema y se arreglaron acá.

| Flujo | Qué pasaba |
| --- | --- |
| Residuos, cantidad | 0,0000000001 daba 500. El máximo pasa a ser el de la columna |
| Residuos, inspecciones y gestión social, km | 5,2504 se redondeaba sin avisar |
| Pasivos detectados, km | un km casi entero, como 999.999,9999999999, pasaba el control |
| Incidentes | sin cambios: el km viene del evento del suceso, de una columna igual, y nadie lo escribe acá |

**Esta PR frena para una persona** porque toca `apps/web/e2e/ambiente.spec.ts` y `apps/web/e2e/api-ambiente-falsa.ts`. El primero solo suma dos tests y el segundo suma la ruta de pasivos y pasa a una función común el rechazo simulado: ningún assert existente cambia.

**Tests:** ningún assert que ya estuviera en `desarrollo` cambió. De los que agregó esta misma PR cambió el texto esperado de dos mensajes (`SIN_LA_LINEA` y `SIN_EL_RAMAL`, en `Captura.test.tsx`): exigían «Elegí otra o descartá este registro.» y «Elegí otro o descartá este registro.», y ahora exigen el texto completo del mensaje nuevo, también por igualdad. Los dos del reintento de lo ya guardado y el de los km comunes ya pasaban con el código anterior: cuidan que no se rompa.

**Pantalla:** la skill `impeccable` no está disponible en esta sesión; se siguió la guía de `/delta4c-dev:ui` y se miraron las capturas a 375 y 1280. Queda en `e2e` en los dos anchos, con axe.

**Para otras tareas:**

- T1-676, al anotar los demás flujos: la regla de los números tiene que quedar dentro de `controlar`, como en puntos y pasivos.
- «Descartar» un rechazado borra el registro y sus fotos sin preguntar. Convendría que confirme.
- Propuesta para `plataforma/ui`: la cola se sigue deteniendo para siempre con un 500 que se repite en el mismo envío. Convendría que, después de varios intentos con el servidor contestando, lo aparte a la vista y siga con el próximo.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** en ambiente, un número que no entra en la base (una extensión de 0,004 metros o de 12345678901, un km con cuatro decimales) se rechaza con un mensaje que dice cuántos decimales admite y cuál es el máximo. Antes el servidor fallaba y la carga del teléfono quedaba trabada, o el número se guardaba redondeado sin avisar. Un punto o un pasivo rechazado ahora se puede abrir en el teléfono, corregir y mandar otra vez con sus mismas fotos. Si la persona ya no tiene asignada esa línea o ese ramal, la pantalla se lo dice y no guarda hasta que elija otro. Si hay una captura sin guardar, antes de abrir el rechazado pregunta.
- **Por qué es sensible:** la línea de base prueba qué pasivos ambientales ya estaban antes de la toma de posesión (contrato 19.4.1 y 9.6.7). Con la cola trabada, todo lo cargado después no salía, y la única salida era cerrar la sesión, que lo borraba.
- **Qué mirar:** al corregir un rechazado se conservan la hora y la posición de cada foto tal como quedaron al sacarla, y la persona puede cambiar todo lo demás, también el km y la fecha del relevamiento. ¿Está bien, o al corregir solo se debería poder cambiar lo que se rechazó? Mirá también el mensaje cuando la persona ya no tiene asignado el ramal o la línea: «Puede que ya se haya guardado: elegí otro ramal solo si el que cargaste estaba mal; si no, descartá este registro». El teléfono no sabe si se guardó. Si no se había guardado, al descartarlo se pierden el registro y sus fotos. ¿Alcanza el mensaje, o conviene pedirle que antes lo consulte?
- **Si está mal:** se limita qué campos se pueden cambiar al corregir, o se cambia el mensaje, en la pantalla; no toca lo guardado. Un registro descartado en el teléfono no se recupera. Lo que se guardó redondeado antes de este cambio queda como está y se puede corregir a mano; el número escrito originalmente no se recupera.
