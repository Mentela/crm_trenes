---
id: T1-221
titulo: Worker, prioridad alta: la exportación completa no deja pedidos colgados al agotar intentos ni restos en claro
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-126, T1-208]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

**Prioridad alta: en la próxima tanda humana, inmediatamente después de T1-208.** Seguimientos de la revisión de la PR #228 (T1-126, integrada en `f24d31d`), sesión del 2026-12-02, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Pedido en curso para siempre si el worker se apaga o muere en el último intento»). Todo en `apps/worker/src/exportacion/exportacionCompleta.ts` (`manejar`), salvo la limpieza al arrancar:

- **(1) Medio: pedido `en-curso` para siempre.** En el `catch` del trabajo, un aborto por apagado del worker relanza sin tocar el pedido (`if (contexto.apagando()) throw error;`, línea 377): pg-boss lo devuelve a la cola y el reintento lo retoma. Pero si era el último intento (`contexto.ultimoIntento`, `apps/worker/src/trabajos.ts`: `job.retryCount >= job.retryLimit`) no hay reintento y el pedido queda `en-curso` para siempre: nadie lo pasa a `fallido` y no se puede pedir otra exportación sobre él.
- **(3) Bajo: pedido `aprobado` al agotar intentos.** Si `cargarPedidoParaExportar` falla por algo que no es `PedidoNoExportable` ni 404 (por ejemplo, la base), el trabajo relanza (línea 323) sin mirar `ultimoIntento`: en el último intento el pedido queda `aprobado` y nadie lo vuelve a encolar.
- **(4) Bajo, privacidad: restos en claro.** La carpeta del intento (`mkdtemp` con prefijo `crm-exportacion-`, línea 348) se borra en un `finally`; si el proceso muere (sin `finally`), queda en `tmpdir()` (o en `carpetaTemporal`) con los CSV en claro, incluidos los reservados si el pedido los pedía.

## Criterio de aceptación

- **(1)** En la rama de apagado del `catch`, si `contexto.ultimoIntento` es `true`, el trabajo llama a `fallar(...)` con un motivo propio (por ejemplo, una constante `MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO`, «el worker se apagó en el último intento») **antes** de relanzar. Si no es el último intento, sigue como hoy (relanza y el reintento lo retoma: el test «un reintento después de un corte…» no cambia). Lo mismo para cualquier otra falla en el último intento: el pedido pasa a `fallido` antes de relanzar (hoy ya lo hace la línea 380; la tarea comprueba que ninguna rama del `catch` relance en el último intento sin pasar por `fallar`).
- **(3)** Si `cargarPedidoParaExportar` falla por otra causa y `contexto.ultimoIntento` es `true`, el trabajo llama a `fallar(...)` con un motivo que dice que no se pudo cargar el pedido (sin el texto crudo del error si puede tener datos del pedido; `motivoDe` como en la línea 380) y después relanza. `marcarFallido` admite `aprobado` → `fallido` (T1-149, trigger de T1-147). Si `fallar` tampoco puede (la base sigue caída), queda en el log, como hoy.
- **(4)** Al arrancar el worker (o al registrar el trabajo; el lugar lo elige la tarea dentro de `apps/worker`), se borran las carpetas `crm-exportacion-*` de la carpeta temporal del trabajo (`carpetaTemporal ?? tmpdir()`): solo hijos directos con ese prefijo, que sean carpetas (`lstat`, sin seguir enlaces simbólicos) y del usuario del proceso. No puede borrar la carpeta de un trabajo vivo de otro proceso del worker en la misma máquina: o borra solo las que tienen más antigüedad que el vencimiento del trabajo (`VENCIMIENTO_DEL_TRABAJO_SEGUNDOS`, 6 h: ningún intento vivo dura más), o la tarea muestra otro mecanismo equivalente. Cada borrado queda en el log con la ruta (sin contenido). Cita: Ley 25.326, art. 9 (seguridad de los datos) y técnico 9.2.6.
- Tests con REQ-PLA-011 en el título (`src/exportacion/exportacionCompleta.test.ts` o uno nuevo), con `crm_app` y `crm_exportacion` contra PostgreSQL y MinIO como los de T1-126: apagado con `ultimoIntento: true` deja el pedido `fallido` con el motivo propio y relanza; apagado con `ultimoIntento: false` lo deja `en-curso` (igual que hoy); `cargarPedidoParaExportar` que falla por la base con `ultimoIntento: true` deja el pedido `fallido` con motivo, y con `ultimoIntento: false` lo deja `aprobado` y relanza; una carpeta `crm-exportacion-*` vieja se borra al arrancar, una reciente no, y un enlace simbólico con ese prefijo no se sigue. Ningún test existente se cambia ni se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #228 (T1-126), sesión del 2026-12-02: seguimientos (1) medio, (3) bajo y (4) bajo de privacidad.
- REQ-PLA-011; técnico 9.2.6; Ley 25.326, art. 9; ADR 0015 y ADR 0016.
- Verificado contra `origin/desarrollo` (`f24d31d`, con la PR #228 integrada): `apps/worker/src/exportacion/exportacionCompleta.ts` (`MOTIVO_VENCIMIENTO`, línea 97; `fallar`, línea 291; `cargarPedidoParaExportar`, línea 309, y su `throw error`, línea 323; `mkdtemp(... "crm-exportacion-")`, línea 348; rama de apagado, línea 377; último intento, línea 380; `rm(carpeta)` en el `finally`), `src/trabajos.ts` (`ultimoIntento`, línea 196; `apagando`), `src/exportacion/exportacionCompleta.test.ts` (contexto con `ultimoIntento: false` y `apagando: () => false`, líneas 71 y 72; «un reintento después de un corte…», línea 376) y `modulos/exportacion/src/aplicacion/avance.ts` (`marcarFallido`: `aprobado` o `en-curso` → `fallido`).

## Notas

- Creada por T1-219 (2026-12-02). Humana: maneja el pedido de la exportación completa con los datos reservados de toda la concesión (como T1-126) y la pidió así la sesión de revisión.
- Depende de T1-208 (`apps/worker`, humana, prioridad alta, primera de la tanda) para no rebasar sobre ella: T1-208 toca `src/registro.ts`, `src/configuracionDeLosModulos.ts` y `src/composicion.test.ts`, y la limpieza al arrancar de esta tarea puede tocar el registro o el arranque del worker. Si al tomarla T1-208 sigue abierta y esta no toca esos archivos, se puede adelantar quitando la dependencia en la PR de plan.
- Si el proceso muere en el último intento (sin manejador que corra), el pedido queda `en-curso`: lo cubre el barrido de T1-222 (`modulos/exportacion`), que es independiente de esta.
- Plan y hecho (2026-12-24, agente autónomo). T1-222, T1-263 y T1-267 no cubren nada de esto: solo el barrido de `modulos/exportacion`.
  1. `src/exportacion/exportacionCompleta.ts`: en el último intento, el apagado pasa el pedido a `fallido` con `MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO` y la falla al cargarlo con `MOTIVO_CARGA_FALLIDA` (sin el texto del error, que queda en la salida del trabajo de pg-boss); después relanzan.
  2. `src/worker.ts` y `src/trabajos.ts`: con el punto 1 solo no alcanzaba. pg-boss aborta los trabajos que no terminan en `WORKER_APAGADO_MS` y no los espera, y el worker cerraba la base enseguida: `fallar(...)` no podía escribir y la carpeta quedaba. El test de `cola.test.ts` con el worker real lo mostró en rojo. Ahora el apagado los espera hasta 5 s más antes de cerrar la base.
  3. `src/exportacion/restos.ts`: limpieza al arrancar, por el gancho nuevo `alArrancar` del trabajo, antes de atender la cola. Solo hijas directas con el prefijo, carpetas por `lstat`, del usuario del proceso y con más de 6 h desde su última modificación (`VENCIMIENTO_DEL_TRABAJO_SEGUNDOS`). Si algo no se puede leer o borrar, queda en el log y el worker arranca igual.
  4. Tests REQ-PLA-011 nuevos en `exportacionCompleta.test.ts`, `cola.test.ts` y `restos.test.ts`, cada uno con su carpeta temporal. Ningún test existente cambió.
- Límites conocidos:
  - La limpieza corre solo al arrancar: si el worker muere y vuelve antes de las 6 h, el resto todavía es reciente y queda hasta el arranque siguiente. Lo resuelve [T1-411](T1-411-worker-prioridad-alta-los-restos-de-la-exportacion-se-borran-tambien-sin-reiniciar.md), que va antes del primer despliegue.
  - Si el trabajo abandonado no termina en los 5 s, el pedido queda `en-curso` hasta el barrido de T1-222 y la carpeta hasta la limpieza.
  - El orquestador tiene que esperar más que `WORKER_APAGADO_MS` (30 s por omisión) más 5 s antes de matar el proceso. El repo no tiene esa configuración: va con el despliegue.
  - Sin la configuración de la exportación (solo fuera de producción) el trabajo no se registra y no hay limpieza.
- Verificación: lint, tipos, límites y trazabilidad en verde. La corrida completa de tests con cobertura dio 6415 de 6422 en verde; los 7 rojos fueron de `apps/datos-de-prueba/src/cargarConRed.test.ts`, por el tope de 60 s con la máquina compartida cargada, y ese archivo solo pasó entero (130 de 130). Se corrió con Node 22; el repo pide 24.
- La revisión de `delta4c-dev:revision` (código y seguridad) se hizo leyendo los roles en esta misma sesión, no en contexto limpio: no había herramienta para lanzar subagentes.
- Revisión independiente en contexto limpio (código y seguridad), hecha después sobre `78d43f9`: sin hallazgos en el código. Un hallazgo en esta nota, ya corregido: la prioridad para la revisión final es alta y no media, porque si está mal quedan datos personales expuestos (`docs/automatizacion.md`, «Cómo se anota»).

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** alta
- **Qué cambió:** un pedido de exportación cuyo último intento se corta por el apagado del worker, o que no se puede cargar, queda `fallido` con su motivo. Al arrancar, el worker borra las carpetas de exportaciones cortadas que tienen más de 6 horas.
- **Por qué es sensible:** esas carpetas pueden tener en claro los datos reservados de toda la concesión (Ley 25.326, art. 9), y el borrado es recursivo y no se deshace.
- **Qué mirar:** ¿se acepta que una carpeta de una exportación cortada quede en el disco del worker hasta el primer arranque posterior a las 6 horas, o hace falta borrarla antes?
- **Si está mal:** se pide una tarea que repita la limpieza sin esperar un arranque; mientras tanto, reiniciar el worker pasadas las 6 horas borra los restos.
