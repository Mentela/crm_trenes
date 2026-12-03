---
id: T1-221
titulo: Worker, prioridad alta: la exportación completa no deja pedidos colgados al agotar intentos ni restos en claro
etapa: 1
modulo: apps/worker
estado: lista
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
