---
id: T1-572
titulo: Web: los avisos de operación en Panorama
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-571]
requisitos: []
requiere_humano: true
---

## Objetivo

Que quien tiene el rol `administracion` vea al entrar los avisos de operación. Con esto se puede dejar de revisar a mano todos los días la cola `exportacion.completa.limpiar-restos`.

## Criterio de aceptación

- Panorama muestra los avisos abiertos y los resueltos hace poco: qué pasó, en qué máquina y ruta, desde cuándo y cuándo se revisó por última vez.
- **Los pide una vez, al entrar, y no repite solo cada tanto:** cada consulta de ese rol se audita y toma la cabeza de la cadena. Un botón los vuelve a pedir.
- Si la última revisión de uno abierto pasó hace más de una hora, avisa que ese worker puede estar apagado.
- Se puede cerrar a mano el de una máquina dada de baja, eligiendo el motivo.
- Los otros roles no lo ven, y la pantalla no lo pide por ellos.
- Tests de los estados (cargando, vacío, con error, con datos) y e2e. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md); Ley 25.326, art. 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Recomendada por la sesión de revisión en la PR #580, 2026-12-28, y decidida por Lorenzo al integrar la de T1-577.
- **Hecha.** El panel está en [AvisosDeOperacion.tsx](../../apps/web/src/paginas/AvisosDeOperacion.tsx), arriba de las etapas en Panorama. Los códigos en palabras y la regla de la hora están en [avisosDeOperacion.ts](../../apps/web/src/logica/avisosDeOperacion.ts). Solo cambió `apps/web`.
- **Cuándo pide.** Una vez cada vez que se entra a Panorama y con «Volver a pedir». Está apagado todo lo que TanStack Query repite solo: al volver a la ventana, al volver la red y ante un error. Al salir de Panorama los avisos se borran de la memoria, así que volver a entrar es otro pedido y otro registro en la auditoría.
- **Un cierre no vuelve a pedir la lista.** El aviso pasa a «Resueltos» con «Recién» en lugar de la hora, porque la API responde sin cuerpo. La hora exacta aparece al volver a pedirlos.
- **Más de una página.** Dice «Hay más avisos que todavía no se ven» y los trae con «Ver más avisos». Si con varias páginas a la vista se vuelven a pedir, se piden todas: un registro por página.
- **Con el rol y el alcance limitado** la API responde 404. Se ve «Los avisos de operación son de toda la concesión» y a quién pedírselo, sin tono de error. Un 404 de una ruta que no existe sí se muestra como una falla.
- **Códigos que la pantalla no conoce** (otro tipo de aviso, otra causa) se muestran con su código. Cuando T1-290 y T1-321 sumen sus tipos, hay que agregarles el texto.
- **Al cerrar a mano,** la API no comprueba que la carpeta esté borrada: lo dice la persona. La pantalla avisa que no alcanza con renombrarla ni con moverla.
- **No es solo para una máquina dada de baja** (corregido el 2026-12-31 por la lectura independiente de la PR #666). [T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md) deja avisos que nunca se cierran solos aunque la máquina ande: los del id provisorio y los que quedaron con un nombre de máquina o un `TMPDIR` anterior. Antes el diálogo decía lo contrario. Ahora dice que primero se arregla (borrar la carpeta o devolver el acceso, según el tipo), que se espera una hora y que, si sigue abierto, se cierra a mano. La alerta de más de una hora sin revisar suma esas causas.
- **A los motivos les falta uno.** La API admite `carpeta-borrada-a-mano` y `volumen-destruido`. Alcanzan para una carpeta que quedó sin borrar. Para la carpeta que no se podía leer, en una máquina que sigue andando, ninguno dice «se devolvió el acceso». Se usa `carpeta-borrada-a-mano`, que ahí se lee «No queda adentro ninguna carpeta «crm-exportacion-»»: si hay una exportación en curso, hay que esperar a que termine. No se inventó otro: la lista está en `plataforma/operacion` y en su tabla, y sumarlo es otra tarea.
- **Sin permiso, los avisos se borran de la memoria, no se ocultan** (misma lectura). Ante un 401, un 403 o el 404 del alcance, al pedirlos o al cerrar uno, se desmonta el panel con sus datos y se borra la consulta de TanStack Query, sin otro pedido. Antes volvían a verse si el pedido siguiente fallaba con 500, y seguían a la vista después de un cierre con 403. El diálogo también se va, porque muestra la máquina y la carpeta; el panel dice que no se cerró y por qué. Si había un pedido en camino, su respuesta se descarta.
- **Los dos 404 del cierre** tienen el mismo `codigo`. El de un aviso que no existe trae su id en `detail`; el del alcance, no. Ante la duda vale el del alcance, que borra. Con el primero, los demás avisos siguen a la vista.
- **El texto del cierre depende del tipo de aviso.** En «No se pudo revisar la carpeta de exportaciones», la carpeta es la temporal entera del worker (por omisión, la del sistema). Ahí dice que no se borre: se devuelve el acceso si la máquina sigue andando, y lo que se borra son las `crm-exportacion-…` de adentro. Las de menos de 7 horas pueden ser de una exportación en curso. El motivo `carpeta-borrada-a-mano` se lee «No queda adentro ninguna carpeta «crm-exportacion-»». De un tipo que no conoce, dice que no se borre nada y a quién preguntarle: T1-290 y T1-321 tienen que sumar también ese texto.
- **Un assert de esta misma PR cambió,** porque pedía el texto falso. «pide confirmación: dice que no se deshace…» exigía «solo para una máquina dada de baja»; ahora exige que no lo diga, que tampoco diga «se cierra solo», y las dos frases nuevas completas. Los demás quedaron igual o suman.
- **Tests en rojo antes** para lo corregido: 200 y después 404, 403 o 401 y 500; el 403 en la página siguiente; el cierre con 403 y con el 404 del alcance; un pedido en camino, y el 404 de un aviso que no existe. Los de permiso miran que la caché de TanStack Query quede vacía. Después se rompió cada condición por separado y siempre falló alguno.
- **Tests que ya estaban en `desarrollo`:** ninguno cambió. `e2e/oidc-falso.ts` suma un usuario con el rol `administracion`, `operacion-del-sistema`. Se rompió a propósito cada condición de cuándo y a quién se pide, una por vez, y siempre falló algún test.
- Las skills `impeccable` y `/delta4c-dev:ui` no estaban disponibles en la sesión. Se siguieron `apps/web/DESIGN.md` y los componentes de `@crm/ui`, y se miraron capturas a 375 y 1280 px, en claro y en oscuro.
- **Falta, en otra tarea de plan:** sacar del [handoff](../handoff-cierre.md), sección c, la revisión diaria de la cola `exportacion.completa.limpiar-restos`, cuando esto esté en producción.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** quien tiene el rol `administracion` ve al entrar a Panorama en qué máquina y carpeta puede haber quedado una exportación sin borrar, y puede cerrar a mano el aviso de una máquina dada de baja o uno que el sistema ya no puede cerrar solo. Si pierde el permiso, lo que ya había leído se borra de la pantalla y de la memoria de la página.
- **Por qué es sensible:** esa carpeta puede tener datos personales sin cifrar de toda la concesión (Ley 25.326, art. 9). Si alguien cierra el aviso sin borrarla, nadie más la busca.
- **Qué mirar:** ¿se entiende, al apretar «Cerrar a mano», que la carpeta se tiene que borrar y que no alcanza con renombrarla ni con moverla? Y si lo que falló fue leer la carpeta de exportaciones, ¿se entiende que esa no se borra entera, sino solo las `crm-exportacion-…` de adentro? ¿Queda claro que, si la máquina sigue andando, primero se arregla y se espera una hora antes de cerrarlo?
- **Si está mal:** se corrige el texto o se saca el panel sin tocar datos; los avisos siguen guardados. Un cierre equivocado no se deshace: hay que ir a la máquina y borrar la carpeta.
