---
id: T1-427
titulo: Worker: un resto de exportación que no se puede borrar le llega a una persona
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-411, T1-570, T1-650]
requisitos: []
requiere_humano: true
---

## Objetivo

Cada worker borra los restos de exportaciones cortadas al arrancar y cada media hora ([T1-411](T1-411-worker-prioridad-alta-los-restos-de-la-exportacion-se-borran-tambien-sin-reiniciar.md)). Si no puede borrar uno, queda un trabajo `failed` en la cola `exportacion.completa.limpiar-restos` y una línea en el log. Nadie recibe un aviso, y son datos personales en claro.

## Criterio de aceptación

- Un resto que no se puede borrar produce un aviso a quien opera el sistema: uno por resto, no uno por vuelta.
- Cuando el resto deja de estar, sale otro aviso que lo da por resuelto.
- Reiniciar el worker no repite los avisos ya dados. Dos workers no dan por resuelto el resto del otro.
- El aviso dice la máquina, la ruta y el código del error. Nunca el contenido.
- También avisa si no se puede leer la carpeta temporal.
- Hoy no hay ningún canal para avisarle a quien opera. Si hace falta uno nuevo, se escribe un ADR en `Propuesta` y la tarea queda `bloqueada`.
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; técnico 9.2.6.

## Notas

- **Sensible:** datos personales en claro en el disco. Prioridad media.
- Pedida por la sesión de revisión en la PR #444, 2026-12-24. No es condición del primer despliegue mientras se cumpla la revisión diaria de esa cola: [handoff](../handoff-cierre.md), sección c.
- **Decidida:** el ADR 0024 se aceptó con cuatro enmiendas, recomendadas en la PR #580 (T1-577). Los avisos van por [T1-570](T1-570-operacion-avisos-para-quien-opera-el-sistema.md). Para esta tarea se suma:
  - El nombre de la máquina es obligatorio en producción: si falta, el worker lo dice al arrancar, como con el resto de su configuración. El `hostname` vale solo en desarrollo.
  - Dos discos con el mismo nombre no se dan por resuelto el aviso entre sí. Propuesta: un id al azar en un archivo dentro de la carpeta de restos, guardado también en el aviso. Va algo más simple si lo cubre.
- **Por qué se bloqueó (2026-12-28).** Esperaba la decisión del [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md), que la sesión de revisión puede tomar por delegación. No se tocó código.
  - **Qué se buscó:** no hay ningún canal que le llegue a una persona. Hay log, colas `failed`, métricas sin colector, webhooks a sistemas externos y los avisos de STC y tráfico, que son del negocio y todavía no tienen pantalla ([T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md)).
  - **Qué propone el ADR:** avisos guardados en un paquete nuevo, `plataforma/operacion`, y mostrados en Panorama al rol `administracion`.
- **Qué queda por hacer si se acepta:**
  1. Una PR de plan abre tres tareas: el paquete `plataforma/operacion` (tabla, permisos y funciones), la ruta en `apps/api` y Panorama en `apps/web`. Esta tarea pasa a `lista` y depende de la primera.
  2. Acá, en `apps/worker`: `src/mantenimiento.ts` y `src/exportacion/restos.ts` dejan el aviso por resto y por carpeta ilegible, y lo cierran cuando ya no está. Hace falta el nombre estable de la máquina en la configuración. `borrarRestosDeExportacion` hoy devuelve solo las fallas: tiene que decir también si pudo leer la carpeta, para no cerrar nada a ciegas.
  3. Tests en rojo antes, con `crm_worker`: uno por resto y no por vuelta, el cierre, un reinicio, dos workers con discos distintos, la carpeta ilegible y que el aviso no lleve contenido.
- **Hecha (2026-12-30).** Diseño aprobado por la sesión de revisión el 2026-12-30:
  - **De dónde sale el id del disco:** el despliegue da una carpeta propia del worker, en el mismo volumen que la de restos y fuera de ella. Ahí hay un archivo por nombre de máquina y carpeta de restos, con un id al azar y ese nombre. No va adentro de la carpeta de restos, como proponía el ADR: si esa no se puede leer, el id tampoco.
  - **Crearlo:** se escribe aparte y se publica con `link`, que no pisa. De dos que arrancan a la vez, el que pierde lee el que quedó. Carpeta 0700, archivo 0600, sin seguir enlaces. Uno roto o vacío no se reemplaza.
  - **Id seguro:** el archivo se lee bien, el nombre guardado es el de la configuración y la carpeta está en el mismo sistema de archivos que la de restos. Se lee en cada vuelta, y otra vez después de mirar los restos. Si algo no coincide, en esa vuelta no se cierra nada.
  - **Sin id seguro:** el worker arranca igual, lo deja en el log como error con el motivo y la carpeta, avisa con un id provisorio de ese proceso y no cierra nada, ni lo que abrió él. Esos avisos los cierra una persona (T1-571 y T1-572).
  - **Si la carpeta de restos pasa a ser otra** (agregado el 2026-12-30, por la revisión de la PR #649): TMPDIR es un enlace que pasa a apuntar a otra, o alguien la renombra y crea una vacía en su lugar. Antes el aviso se cerraba con el resto todavía en el disco.
    - Cada vuelta empieza por la ruta real y el inodo de la carpeta. Con esa ruta se limpia y se avisa.
    - El nombre del archivo del id sale de la máquina, esa ruta y ese inodo. Otra carpeta es otro archivo, con otro id, así que los avisos de la anterior no se tocan: ni en esa vuelta, ni en las que siguen, ni después de reiniciar. Si vuelve la anterior, vuelve su id y los cierra.
    - Lo guardado no cambia de forma y ningún archivo se reescribe. El proceso que ya tuvo un id crea el de otra carpeta solo si el archivo de la anterior sigue ahí y se lee bien.
    - El dispositivo se compara antes y después dentro de la vuelta, pero no va en el nombre del archivo: su número puede cambiar al reiniciar la máquina, y todos los avisos quedarían abiertos y repetidos. Que sea el mismo volumen lo dice el archivo, que está en él.
  - **Cuándo cierra:** si en esa vuelta leyó la carpeta que contiene el resto y `lstat` del resto da `ENOENT`. El de la carpeta ilegible, cuando la vuelve a leer.
  - **Lo de antes sigue:** el trabajo `failed`, la línea del log y la cola. Si el aviso no se puede guardar, queda en el log y nada de eso cambia.
- **Dos variables nuevas, obligatorias en producción:** `WORKER_MAQUINA` y `WORKER_CARPETA_DEL_DISCO`. Si falta una, el worker no arranca y la nombra junto con los demás problemas. Tampoco arranca si la carpeta no es una ruta absoluta o está adentro de la temporal. En desarrollo valen el `hostname` y `~/.crm-ferroviario-worker`. `.env.example` no se tocó, porque es un archivo de control. El texto que iría:

  ```
  # Worker: nombre de la máquina y carpeta del id de su disco, en el mismo volumen que TMPDIR y fuera de ella. Obligatorias en producción.
  WORKER_MAQUINA=
  WORKER_CARPETA_DEL_DISCO=
  ```

- **Para el despliegue:**
  - `WORKER_CARPETA_DEL_DISCO` y `TMPDIR` van en el mismo volumen. Conviene que la primera sea una subcarpeta que todavía no existe: la crea el worker, si existe la de arriba. Si ya existe, tiene que ser de su usuario y sin permisos para otros; si no, el id no es seguro.
  - Un volumen que cambia los permisos al montarse (`fsGroup` de Kubernetes) también deja el id como no seguro: cada arranque repite el aviso y ninguno se cierra solo. El log lo dice en cada vuelta.
- **Límites:**
  - Un disco copiado entero a otra máquina con el mismo nombre comparte el id (aceptado por la sesión de revisión). También está en la cabecera de `identidadDelDisco.ts`.
  - Dos volúmenes de contenedores guardados en el mismo disco del anfitrión se ven como un solo sistema de archivos. Si el id está en uno, los restos en otro, y el segundo se reemplaza por uno vacío al que el sistema le da el mismo inodo, se cerrarían avisos. Se evita con las dos carpetas en el mismo volumen.
  - Si la carpeta de restos no existe, no se sabe en qué sistema de archivos estaría: ese aviso va con el id provisorio y se repite en cada arranque.
  - **Con cualquier id que no sea seguro** el aviso se repite en cada arranque, y puede duplicar uno que ya estaba abierto con el id seguro. Ninguno de esos se cierra solo: se cierran a mano.
  - Si se cambia `WORKER_MAQUINA` con avisos abiertos, los del nombre anterior no se cierran solos: hay que revisarlos a mano. Lo mismo si se cambia `TMPDIR` a otra carpeta. También está en la cabecera de `identidadDelDisco.ts`.
  - Si mueven la carpeta de restos a otro disco y crean otra en su lugar, el sistema puede darle el mismo inodo y se vería como la misma. Al revés, si un sistema de archivos cambia los inodos en cada montaje, los avisos anteriores quedan abiertos y se cierran a mano.
- **Tests en rojo antes,** con el worker en modo producción y `crm_worker`. Después se rompió a propósito cada condición de cierre, una por vez. Falla algún test con todas menos dos, que se quedan aunque al correr sean redundantes: `if (!antes.seguro) return` y `if (!despues.seguro) return`. Sin un id seguro no hay dispositivo que comparar y el id provisorio nunca es el guardado, así que tampoco se cerraría nada. Se quedan porque dicen la regla y porque sin ellas no pasan los tipos. La primera lectura de la carpeta contenedora solo la cubre el test que cuenta las dos lecturas. El caso sin permiso de lectura corre como un usuario sin privilegios si los tests corren como root; antes comprueba que ese usuario llega a la carpeta, y si no, falla diciendo por qué. El montaje real se probó a mano con dos `tmpfs`.
- **Tests existentes que cambiaron.** Solo lo que preparan; ningún assert:
  - `principal.test.ts`: el entorno completo de producción (`EXPORTACION_DE_PRODUCCION`) suma las dos variables. Sin ellas el worker sale antes de llegar a lo que cada test mira.
  - `composicion.test.ts` (REQ-PLA-011, «exportación registra su vencimiento…»): la configuración de la exportación suma `disco`, que la composición ahora exige.
- **Mientras tanto** sigue la revisión diaria de la cola ([handoff](../handoff-cierre.md), sección c), y sigue hasta que esté la pantalla.
- Ajustada el 2026-12-30 por [T2-107](T2-107-plan-seguimientos-de-las-pr-642-a-649.md): espera a [T1-650](T1-650-api-el-test-de-punta-a-punta-de-la-exportacion-levanta-el-worker-con-su-maquina-y-su-carpeta.md), que le da al test de punta a punta de la API las dos variables nuevas del worker.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** si en el disco de un worker queda una carpeta con datos personales en claro que no se puede borrar, queda un aviso guardado para quien opera el sistema, uno por carpeta. Dice la máquina, la ruta y el código del error, y se cierra solo cuando la carpeta ya no está. Si la carpeta temporal del worker se cambió por otra, los avisos de la anterior los cierra una persona. La pantalla que lo muestra es de T1-572. Para ponerlo en marcha hay que darle a cada worker un nombre de máquina y una carpeta propia.
- **Por qué es sensible:** esa carpeta puede tener los datos reservados de toda la concesión (Ley 25.326, art. 9). Si un aviso se cerrara de más, nadie iría a borrarla.
- **Qué mirar:** ¿está bien que, ante cualquier duda sobre el disco, el aviso quede abierto hasta que una persona lo cierre, aunque a veces la carpeta ya no esté?
- **Si está mal:** se dejan de escribir los avisos sin tocar datos del negocio; el log y la cola `exportacion.completa.limpiar-restos` siguen como estaban. Hasta que esté la pantalla, alguien revisa esa cola todos los días.
