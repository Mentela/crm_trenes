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

- Contrato 6.3.1 a 6.3.4: `pedirDesafectacion` rechaza con 422 (`tramo-sin-vigencia` o un código propio, con el mensaje que diga la fecha de la versión futura) un tramo que tiene una versión de progresivas con `vigenteDesde` posterior a `pedidoEl`. No escribe pedido, auditoría ni evento.
- Después de tomar el lock, `pedirDesafectacion` vuelve a leer las versiones del tramo (o toma antes un lock que serialice con `cambiarProgresivas`) y decide con esa lectura.
- Dos tests con REQ-RED-032 en el título: (1) un tramo con una versión de progresivas que empieza después del día del pedido da 422 y no deja pedido ni evento; (2) `pedirDesafectacion` en paralelo con `cambiarProgresivas` sobre el mismo tramo no da `tramo-sin-vigencia` falso: o pide sobre la versión vigente, o lo rechaza el 409 de `cambiarProgresivas`.
- Ningún test existente se afloja; `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #197 (T1-70), seguimientos del 2026-12-01 (un medio y un bajo); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Contrato 6.3.1 a 6.3.4 y 7.4.1; REQ-RED-032.
- Código en `origin/desarrollo` (`bb97b5c`): `modulos/red-ferroviaria/src/aplicacion/desafectacion.ts` (`pedirDesafectacion`), `redALaFecha.ts` (`leerVersiones`) y `progresivas.ts` (`cambiarProgresivas`).

## Notas

- Creada por T1-196 (2026-12-01). Automática: depende solo de T1-70 (hecha, integrada en `455c64b`). Las tareas pendientes de `modulos/red-ferroviaria` no tocan `desafectacion.ts`.
