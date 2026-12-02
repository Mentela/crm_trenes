---
id: T1-219
titulo: Plan: correcciones de T1-212, T1-215 y T1-216 y seguimientos de las PR 214, 222 y 228
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan los cambios pedidos por la sesión de revisión del 2026-12-02, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»): correcciones de las especificaciones de T1-212, T1-215 y T1-216 (entraron con la PR #226, T1-209, y están `lista`, sin tomar), la decisión final de la revisión de la PR #214 (T1-187) sobre las huellas del historial y los seguimientos de las revisiones de las PR #222 (T1-201) y #228 (T1-126). No toca código.

## Criterio de aceptación

- T1-216 (`modulos/bienes`): el test «poner nula la secuencia de una comunicación» (imposible: `auditoria_secuencia` es `not null`) pasa a una fila que apunta a un registro de la auditoría que no existe o a otro registro; aclara que `historialDelModulo` no devuelve huellas. Estado y `requiere_humano` sin cambios.
- T1-215 (`plataforma/ui`): se descarta partir la cifra con espacios duros (rompe `reloj-compacto.test.tsx`, línea 69, no autorizada); quedan los grupos con `nowrap` o la columna que crece, y los espacios duros solo si sin ellos no se cumplen 1.4.4 y 1.4.10, con la línea 69 sumada entonces a la autorización. Estado y `requiere_humano` sin cambios.
- T1-212 (`plataforma/auditoria`): exige el rol `cnrt` (técnico 9.1.4 y 10.2, `plataforma/identidad/src/permisos.ts`) y toma la autoridad del usuario autenticado, nunca del cuerpo; no supone que el historial entregue huellas. Estado y `requiere_humano` sin cambios.
- T1-213 (`plataforma/auditoria`): no supone que el historial entregue huellas; suma el caso de dos anclas con un depurado entre medio. `anclarCabeza` sigue en T1-213.
- T1-220 (`plataforma/db`, humana): la exportación rechaza una tabla cuyo archivo pisa `manifiesto.json`, abre con `"wx"` y exige un destino nuevo o vacío.
- T1-221 (`apps/worker`, humana, prioridad alta, después de T1-208): `fallar(...)` en el apagado y en la carga del pedido cuando es el último intento, y limpieza al arrancar de los restos `crm-exportacion-*`.
- T1-222 (`modulos/exportacion`, humana): el barrido diario pasa a `fallido` los pedidos `en-curso` que superan un tiempo máximo configurable, con motivo propio.
- T1-223 (`modulos/sucesos`, automática, depende de T1-89): editar el suceso autoriza antes de bloquear la fila; seguimiento bajo de la revisión de la PR #229.
- `plan/decisiones.md`: diez filas del 2026-12-02 en «Aceptadas por delegación» (una reemplaza a la de «Huella de un registro depurado en el historial», que queda marcada como superada sin borrarse; una es la que faltaba de la revisión de la PR #221).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-02 de las PR #214, #221, #222, #226 y #228; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`f24d31d`, con las PR #214, #222, #223, #225 y #228 integradas): `plataforma/ui/src/componentes/reloj-compacto.test.tsx` (líneas 52, 55 a 58 y 69) y `src/logica/plazo.ts` (`formatearDuracion`); `modulos/bienes/db/migraciones/0009-acta-del-inventario-inicial.sql` (líneas 41, 42, 68 y 69, `not null`); `plataforma/identidad/src/permisos.ts` (`ROLES.cnrt`, `ROLES_INCOMPATIBLES_CON_CONCESIONARIO`) y `plugin.ts` (`request.usuario`); `plataforma/auditoria/src/historial.ts` y `SPEC.md` («Sin huellas»), `verificar.ts` (`anclarCabeza`); `plataforma/db/src/exportacion.ts` (líneas 145, 254 a 265, 310, 468 y 504); `apps/worker/src/exportacion/exportacionCompleta.ts` (líneas 97, 291, 309, 323, 348, 377 y 380) y `src/trabajos.ts`; `modulos/exportacion/src/worker.ts` y `src/aplicacion/avance.ts`. `origin/tarea/T1-187` (`9e6421a`) ya está en `origin/desarrollo` (PR #214, `202c5ab`).

## Notas

- Creada el 2026-12-02; `hecha` al integrarse.
- Ya cubierto, sin tarea nueva:
  - **B (PR #214):** la decisión de que `historialDelModulo` no devuelve ninguna huella ya está integrada (`9e6421a`, PR #214 integrada en `202c5ab`; `historial.ts` y `SPEC.md`, «Sin huellas»; Notas de T1-187). Esta PR solo agrega la fila en `plan/decisiones.md`, marca la anterior como superada y ajusta T1-212, T1-213 y T1-216 para que no supongan huellas en el historial.
  - **D (0), PR #228:** T1-126 ya está `hecha` y su código ya toma `incluirReservados` del pedido (`exportacionCompleta.ts`, `pedido.incluyeReservados`; Notas de T1-126, «Decisión de la sesión»). Solo se agrega la fila en `plan/decisiones.md`; el archivo de T1-126 no se toca.
  - Nada de C ni de D (1) a (4) estaba en `plan/tareas/` ni en `plan/decisiones.md` (búsqueda de `manifiesto`, `wx`, enlaces simbólicos, `ultimoIntento`, `apagando`, `crm-exportacion-` y `en-curso` con tiempo máximo).
- T1-220 es humana porque toca la exportación completa (técnico 9.2.6), como T1-183 y T1-201. T1-221 y T1-222 son humanas porque manejan el pedido de la exportación completa con los datos reservados (todas las tareas de `modulos/exportacion` y T1-126 lo son). T1-221 depende de T1-208 (humana, prioridad alta, `apps/worker`) para no rebasar sobre ella; T1-222 es independiente de T1-221. Ninguna automática depende de ellas.
- **Para Lorenzo, antes de producción (PR #225, T1-197):** revisar los usuarios reales de Keycloak. Si alguno combina el rol `concesionario` con `cnrt`, `operador` o `subcontratista` (`ROLES_INCOMPATIBLES_CON_CONCESIONARIO`, `plataforma/identidad/src/permisos.ts`), desde T1-197 el verificador lo rechaza y va a recibir 403 en todas las rutas. No es tarea: es una revisión de datos reales de una persona.
- No toca código, archivos de control ni `docs/fuentes/`.
