---
id: T1-204
titulo: Bienes: reenviar una foto pendiente reusa su carga, el alta distingue sus errores y hay tope de observaciones por bien
etapa: 1
modulo: modulos/bienes
estado: lista
depende: []
requisitos: [REQ-BIE-005]
requiere_humano: false
---

## Objetivo

Seguimientos de la revisión de la PR #213 (T1-135, integrada en `231e04c`), decididos en la sesión de revisión del 2026-12-02 por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Reenvío de una foto pendiente»). Hoy, si la subida de una foto se corta, su intención queda `pendiente` y reenviar la misma foto da 422 (la huella ya está ocupada, `huellasDeLaObservacion` en `src/aplicacion/observaciones.ts` cuenta las pendientes): el usuario no tiene cómo terminar la carga hasta que la concilie el worker (T1-206). Además, el alta envuelve cualquier error del paso 3 como carga incompleta, falta un test del informe conjunto con fotos pendientes y no hay tope de observaciones por bien.

## Criterio de aceptación

- **Reintento idempotente por huella** (contrato 6.3.5: la oportunidad de observar es una sola y dura hasta el cierre del informe inicial; no se pierde por un corte de la subida). En `agregarFotos` (`src/aplicacion/observaciones.ts`), una foto cuya huella calculada coincide con una intención `pendiente` **de la misma observación** no da 422: reusa esa intención (mismo id de foto y misma clave del almacén, sin fila nueva) y vuelve a subir a esa clave. No cuenta dos veces para el tope de fotos (`MAXIMO_DE_FOTOS`, `src/dominio/observacion.ts`). La intención se toma con la fila bloqueada (`for update`) dentro de la transacción del paso 1, que ya tiene el candado de la línea (`observacionParaFotos`); el reintento se audita con su propia acción (por ejemplo `reintentar-carga-de-fotos`, con la clave y la foto reusada). Si el tipo que se calcula ahora no es el de la intención, 422 en `fotos/<i>/tipo`.
  - Si el almacén responde que la clave ya existe (`subir` usa `IfNoneMatch: "*"` y da 409 `conflicto`, `plataforma/archivos/src/almacen.ts`), el archivo ya llegó en el intento anterior: la intención sigue `pendiente` para la conciliación (T1-206) y la respuesta es un 502 con código propio (por ejemplo `foto-pendiente-de-conciliar`), no `foto-no-subida`. No se sube a otra clave.
  - Una foto `guardada` repetida sigue dando 422 en `fotos/<i>/huella`, y una `fallida` sigue sin ocupar la huella (`huellasDeLaObservacion` excluye `fallida`), como hoy.
  - **Se autoriza cambiar el test** `modulos/bienes/src/http/observaciones.test.ts`, líneas 603 a 608 (en `231e04c`: el bloque «La pendiente cuenta como foto cargada: la misma foto no se vuelve a registrar», que espera 422 en `fotos/0/huella`), porque cambia la regla: el reenvío de la foto `n` pendiente pasa a dar 200 con la foto guardada en la misma fila (misma `archivo_clave`, `estado` `guardada`). El resto de ese test (502, fila pendiente, auditoría y eventos) no se afloja.
- **El alta distingue los errores de la carga** (hoy `registrarObservacion` envuelve todo `ErrorDeDominio` del paso 3 en `CargaDeFotosIncompleta`, `src/aplicacion/observaciones.ts` líneas 331 a 337 y `src/aplicacion/fotos.ts`):
  - la subida que falla (`foto-no-subida`, `huella-del-almacen-no-coincide`, el 502 nuevo de arriba) sigue como hoy: 502 con la observación nombrada (`Location` y detalle);
  - el 409 (la foto ya no estaba pendiente) y el 422 `informe-inicial-cerrado` de `completarCarga` (el informe se cerró mientras subía, contrato 6.3.5) responden con un código propio que diga que la observación quedó registrada y las fotos quedaron sin completar (por ejemplo 409 `fotos-sin-completar`), con la observación nombrada y la causa en el detalle;
  - el 404 de `completarCarga` (el usuario perdió el alcance sobre el bien entre el paso 1 y el 3, contrato 7.2.10.2) sale como 404 sin `Location` ni el id de la observación: no se le nombra un recurso que ya no puede ver.
- **Test del informe conjunto cerrado con fotos pendientes** (contrato 6.1.5 y 6.3.5; REQ-BIE-005: las discrepancias se asientan en el informe): una observación con una foto `guardada` y otra `pendiente` (almacén de prueba que falla en la segunda carga); al cerrar el informe conjunto, el informe lleva solo la guardada (`observacionesDeBienes` lee `estado = 'guardada'`, `src/aplicacion/observaciones.ts`). El entorno de `src/http/informesConjuntos.test.ts` hoy no tiene almacén (comentario en la línea 174): el test arma uno de prueba, sin aflojar los que ya están.
- **Tope de observaciones por bien.** El almacén es COMPLIANCE y lo que se sube no se borra (ADR 0002; `plataforma/archivos/src/almacen.ts`), y hoy solo hay tope de fotos por pedido y por observación (`src/dominio/observacion.ts`, `MAXIMO_DE_FOTOS_POR_PEDIDO` y `MAXIMO_DE_FOTOS`): con observaciones sin límite, las fotos de un bien tampoco lo tienen. `DependenciasDeBienes` (`src/aplicacion/bienes.ts`) y `crearPluginDeBienes` (`src/http/index.ts`) suman `maximoDeObservacionesPorBien?: number`, con un valor por omisión en una constante del dominio que cite su motivo (contrato 6.3.5, una sola oportunidad durante el informe inicial; y el almacén que no se vacía). Pasado el tope, el alta da 422 con código propio (por ejemplo `tope-de-observaciones`) sin registrar ni subir nada; se cuenta con el candado de la línea que ya toma el alta (`bienAutorizado` con `bloquear`).
- Tests contra PostgreSQL y MinIO reales en `src/http/observaciones.test.ts` (y `informesConjuntos.test.ts` para el informe), con `REQ-BIE-005` en el título: reenvío de una pendiente que se guarda en la misma fila y no suma al tope; reenvío cuando la clave ya existe (almacén de prueba que responde 409), que deja la pendiente y da el 502 nuevo; reenvío de una guardada, 422; tipo distinto, 422; alta con 409 o 422 en el paso 3, código propio con la observación nombrada; alta con 404 en el paso 3, sin `Location`; informe conjunto cerrado con solo las guardadas; tope de observaciones inyectado bajo, 422 sin llamar a `subir`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #213 (T1-135), sesión del 2026-12-02: un hallazgo medio (reintento de la pendiente; decisión por delegación) y tres bajos (errores del alta, test del informe, tope y frecuencia).
- REQ-BIE-005; contrato 6.1.3, 6.1.5, 6.3.5 y 7.2.10.2; ADR 0002.
- Verificado contra `origin/desarrollo` (`231e04c`): `modulos/bienes/src/aplicacion/observaciones.ts` (`huellasDeLaObservacion`, `registrarObservacion`, `completarCarga`, `agregarFotos`, `observacionesDeBienes`), `src/aplicacion/fotos.ts` (`CargaDeFotosIncompleta`, `subirFotos`), `src/dominio/observacion.ts`, `src/http/observaciones.test.ts` (líneas 603 a 608) y `src/http/informesConjuntos.test.ts` (línea 174); `plataforma/archivos/src/almacen.ts` (`IfNoneMatch: "*"`, 412 → 409).

## Notas

- Creada por T1-203 (2026-12-02). Automática: T1-135 ya está integrada (`231e04c`), no suma escritores al almacén (las fotos ya se suben desde `modulos/bienes`) y el cambio del test de las líneas 603 a 608 está autorizado acá por la decisión de la sesión de revisión.
- La sesión de revisión pidió poner el reintento en T1-136, pero T1-136 es de `apps/api` (pasar el almacén a los plugins): por la regla de un módulo por tarea va acá.
- **Límite de frecuencia de cargas por usuario:** queda fuera. `modulos/bienes` no tiene infraestructura de límite de frecuencia y la de sucesos todavía no existe (la planea T1-129, `lista`, con 429 por usuario y por suceso). Queda en `plan/decisiones.md`, «Pendientes de revisar», fila «Límite de frecuencia de las cargas de fotos de bienes»: cuando T1-129 lo resuelva, se abre la tarea de bienes con el mismo criterio.
- La conciliación de las pendientes la hacen T1-206 (caso de uso en `@crm/bienes/worker`) y T1-207 (registro en `apps/worker`).
