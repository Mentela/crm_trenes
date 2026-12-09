---
id: T1-198
titulo: Red ferroviaria: el pedido de desafectación rechaza un tramo con progresivas futuras y relee las versiones tras el lock
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-70]
requisitos: [REQ-RED-032]
requiere_humano: false
---

## Objetivo

Seguimientos de la revisión de la PR #197 (T1-70, integrada en `455c64b`), aplicados por delegación de Lorenzo (sesión de revisión, 2026-12-01; `plan/decisiones.md`, «Aceptadas por delegación»):

- **Medio.** `pedirDesafectacion` (`src/aplicacion/desafectacion.ts`) mira solo que el tramo tenga una versión sin baja y que rija el día del pedido (`versionALaFecha(versiones, pedido.pedidoEl)`). Un tramo con una versión de progresivas que empieza después de `pedidoEl` (un cambio de progresivas ya cargado con vigencia futura) se acepta, y después el pedido queda trabado: al aprobarlo, 422; al corregir las progresivas, 409 (`cambiarProgresivas` rechaza un tramo con pedido abierto).
- **Bajo.** Las versiones se leen con `for update of t` (`leerVersiones(..., { bloquear: true })`, `redALaFecha.ts`). Si `cambiarProgresivas` corre en paralelo, el `select ... for update` espera, pero en READ COMMITTED no ve la versión nueva que insertó la otra transacción: ve la vieja ya cerrada y responde un 422 `tramo-sin-vigencia` falso.

## Criterio de aceptación

- Contrato 6.3.1 a 6.3.4: `pedirDesafectacion` rechaza con 422 y el código propio `tramo-con-progresivas-futuras` (no `tramo-sin-vigencia`, que queda para el tramo sin versión vigente o con baja), con un mensaje que dice la fecha de la versión futura, un tramo que tiene una versión de progresivas con `vigenteDesde` posterior a `pedidoEl`. No escribe pedido, auditoría ni evento.
- Después de tomar el lock, `pedirDesafectacion` vuelve a leer las versiones del tramo (o toma antes un lock que serialice con `cambiarProgresivas`) y decide con esa lectura.
- Dos tests con REQ-RED-032 en el título: (1) un tramo con una versión de progresivas que empieza después del día del pedido da 422 `tramo-con-progresivas-futuras` y no deja pedido, auditoría ni evento; (2) `pedirDesafectacion` en paralelo con `cambiarProgresivas` sobre el mismo tramo no da `tramo-sin-vigencia` falso: o pide sobre la versión vigente, o lo rechaza el 409 de `cambiarProgresivas`, o da 422 `tramo-con-progresivas-futuras` si la versión nueva de `cambiarProgresivas` empieza después del día del pedido. Con el código propio, el test distingue ese rechazo legítimo del `tramo-sin-vigencia` falso.
- Ningún test existente se afloja; `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #197 (T1-70), seguimientos del 2026-12-01 (un medio y un bajo); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Revisión de la PR #210 (T1-196), 2026-12-02, punto 3 (bajo): los criterios 1 y 2 se contradecían (el 1 admitía `tramo-sin-vigencia` y el 2 lo da por falso); se usa un código propio (`plan/decisiones.md`, fila «Código del rechazo por progresivas futuras en la desafectación»).
- Contrato 6.3.1 a 6.3.4 y 7.4.1; REQ-RED-032.
- Código en `origin/desarrollo` (`7b73e71`): `modulos/red-ferroviaria/src/aplicacion/desafectacion.ts` (`pedirDesafectacion`; `leerVersiones(..., { bloquear: true })` en la línea 98 y `versionALaFecha` en la 109), `redALaFecha.ts` (`leerVersiones`, línea 44) y `progresivas.ts` (`cambiarProgresivas`, línea 40). `tramo-con-progresivas-futuras` no existe hoy en el módulo.

## Notas

- Creada por T1-196 (2026-12-01). Automática: depende solo de T1-70 (hecha, integrada en `455c64b`). Las tareas pendientes de `modulos/red-ferroviaria` no tocan `desafectacion.ts`.
- Ajustada por T1-202 (2026-12-02): el 422 de las progresivas futuras usa el código propio `tramo-con-progresivas-futuras`.
- Plan (2026-12-09): (1) tests REQ-RED-032 primero en `src/aplicacion/desafectacion.test.ts`: el 422 por progresivas futuras y la carrera con `cambiarProgresivas` en orden fijado (una transacción abierta hace el primer paso, el segundo se lanza desde otra conexión hasta que `pg_blocking_pids` lo muestra esperando, y recién ahí se confirma), en los tres órdenes; (2) error `tramoConProgresivasFuturas` en `src/dominio/desafectacion.ts`; (3) `pedirDesafectacion` relee las versiones tras el lock y rechaza la versión futura.
- Hecho (2026-12-09):
  - `pedirDesafectacion` lee las versiones con `versionesBloqueadas`: toma el lock (`for update of t`) y vuelve a leer con una sentencia nueva (otro snapshot en READ COMMITTED) hasta que el conjunto de versiones no cambia. Con todas las versiones bloqueadas nadie agrega otra (`cambiarProgresivas` y la desafectación bloquean la última para cerrarla), así que esa lectura vale hasta el commit. Releer en vez de SERIALIZABLE es lo que ya registra `plan/decisiones.md` (fila del 2026-12-01): no hizo falta un ADR.
  - Contrato 6.3.1 a 6.3.4: una versión con `vigenteDesde` posterior a `pedidoEl` da 422 `tramo-con-progresivas-futuras`, con la fecha y los km de la versión futura; se evalúa después de `tramo-sin-vigencia` (sin versión vigente o con baja), que no cambia.
  - Tests REQ-RED-032 nuevos: el rechazo por progresivas futuras sin pedido, auditoría ni evento (y el pedido desde la fecha nueva sí pasa); la carrera en orden fijado: cambio retroactivo primero → el pedido va sobre la versión nueva; cambio futuro primero → 422 `tramo-con-progresivas-futuras` sin dejar nada; pedido primero → 409 `pedido-en-curso` de `cambiarProgresivas`. Sin la relectura, el primer caso daba el `tramo-sin-vigencia` falso (visto antes del arreglo).
  - Las progresivas futuras de los tests rigen desde el 2026-03-23 para no mover los totales del 19 y 20 de marzo que mide otro test de la misma base.
  - `SPEC.md` del módulo documenta el código nuevo y la relectura. REQ-RED-032 ya estaba en `Estado: hecho`.
  - Revisión: el plugin no permite lanzar subagentes en esta sesión (no hay herramienta de subagentes); se hizo la revisión con el rol de `revisor-codigo` en esta misma sesión. Fuera de alcance, visto en la revisión: dos pedidos con los mismos tramos en distinto orden (`[A, B]` y `[B, A]`) bloquean en distinto orden y pueden terminar en deadlock de la base; es previo a esta tarea.
