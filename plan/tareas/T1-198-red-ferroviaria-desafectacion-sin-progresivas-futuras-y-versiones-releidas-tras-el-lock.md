---
id: T1-198
titulo: Red ferroviaria: el pedido de desafectación rechaza un tramo con progresivas futuras y relee las versiones tras el lock
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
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
