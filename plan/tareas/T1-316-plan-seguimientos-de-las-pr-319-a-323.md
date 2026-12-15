---
id: T1-316
titulo: Plan: seguimientos de las PR #319 a #323 (límite de subidas de la constatación, TdP de la línea del reclamo, anclaje contrastado con un repetido y marcas en el tope de versiones)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron la revisión independiente de la PR #323 (T1-310, `apps/api`, `3b566e2`) y los mensajes de la sesión de revisión del 2026-12-15 sobre las PR #319 a #323 (ítems a a g), con las decisiones que la sesión tomó por delegación de Lorenzo. Las cinco PR ya están integradas en `desarrollo` (`442bcec`): las citas van al código integrado. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, una por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-317](T1-317-api-el-limite-de-subidas-de-la-constatacion-cuenta-antes-de-leer-el-cuerpo-y-acota-los-pedidos-en-curso-por-usuario.md) (`apps/api`, humana, depende de T1-310): el límite de subidas de la constatación cuenta en `preParsing`, también los cuerpos inválidos, con tope de tamaño antes de parsear (a); y un tope de pedidos en curso por usuario, liberado en `onResponse` u `onRequestAbort` (b). De seguridad: agotamiento de recursos. Solo no cuentan el 401 y el 403 de la identidad (`onRequest`); el 404 o 403 por alcance del reclamo, resuelto en la aplicación, sí cuenta, con test.
  - [T1-319](T1-319-api-tope-comun-antes-de-parsear-para-las-rutas-con-cuerpo-grande.md) (`apps/api`, humana, depende de T1-317): un tope común antes de parsear para todas las rutas con `bodyLimit` grande (fotos e inventario inicial de bienes, `ambiente`, `sucesos` y `trafico`, y también las dos de la constatación, que suman ese tope común, uno solo y compartido, a los de T1-317), con el gancho de `preParsing` de T1-317: tope de tamaño y de pedidos en curso por usuario, elegidas por `request.routeOptions.bodyLimit` sin tocar los módulos, con la lista exacta de rutas fijada por un test, con tests REQ-PLA-010 (parte no cargada del ítem a, que la sesión pasó de la sección e a tarea; fila en «Aceptadas por delegación» de [`plan/decisiones.md`](../decisiones.md)). De seguridad: agotamiento de recursos.
  - [T1-318](T1-318-bienes-la-fecha-del-acta-de-constatacion-se-compara-con-la-tdp-de-la-linea-del-reclamo.md) (`modulos/bienes`, humana, depende de T1-253 y T1-313): `limitesDe` (`constatacionDelReclamo.ts:108`) compara la fecha del acta con el Acta de TdP de la **línea del reclamo**, no con la del inventario que contiene al bien, con test REQ-BIE-007 de un bien dado de alta después del congelamiento (d; contrato 9.6.7).
- Tareas existentes ajustadas (sin cambiar id ni estado; «Ajustada por T1-316» en Notas):
  - [T1-314](T1-314-auditoria-el-registro-de-la-verificacion-para-terceros-guarda-el-ultimo-anclaje-contrastado.md): criterio nuevo del registro repetido. `recorrer` se ajusta a `SPEC.md` (línea 69): con un repetido, `ultimoAnclajeContrastado` es el último anclaje **anterior** al registro fallido, no `primerError.secuencia` (hoy `terceros.ts:492` contrasta la primera copia y `terceros.ts:516` corta en la segunda con esa misma secuencia), con test REQ-PLA-003 de un repetido en 2 y anclajes en 1 y 2 (e).
  - [T1-315](T1-315-archivos-versionesde-mide-la-lectura-de-retenciones-y-la-acota.md): el criterio «Tope de versiones» dice que las marcas de borrado cuentan para el tope de 100, con test de 100 versiones y 1 marca, que lanza (g).
- [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», fila «Umbral de la medición y tope de versiones de `versionesDe`», y [`plan/handoff-cierre.md`](../handoff-cierre.md), sección a, la misma fila: las marcas de borrado cuentan para el tope (g).
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección e (deuda técnica): dos filas de la #323, el comentario de `barrer()` (c) y el test «REQ-BIE-007: tiene cota…» que mide con `usuarios()` (f), con la advertencia de que arreglar f cambia un test existente. La parte no cargada del ítem a no queda ahí: es T1-319.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión independiente de la PR #323 (T1-310, `3b566e2`), 2026-12-15, ítems a, b y c, y decisión de la sesión de revisión del mismo día, por delegación: a y b a una tarea de `apps/api`; c a la sección e.
- Mensajes de la sesión de revisión del 2026-12-15 sobre las PR #319 a #323: seguimientos con efecto legal d (#319, T1-253) y e (#320, T1-291), con las PR «Lista para integrar»; f (#323, deuda técnica) y g (#322, T1-312, bajo, por delegación).
- Código leído en `origin/desarrollo` (`442bcec`): `apps/api/src/limiteDeSubidasDeLaConstatacion.ts`, su test, `src/app.ts` y `src/arranque.ts`; `plataforma/identidad/src/plugin.ts`; `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts`, `reclamos.ts`, `inventarioInicial.ts`, `src/http/index.ts` y `db/migraciones/0006-inventario-inicial-y-linea-de-base.sql`; `plataforma/auditoria/src/terceros.ts`, `terceros.test.ts`, `auditoria.test.ts` y `SPEC.md`; `plataforma/archivos/src/almacen.ts`.

## Notas

- **Humana:** crea y ajusta tareas de zonas marcadas (`plataforma/auditoria`, `plataforma/archivos`), una tarea con efecto legal (contrato 9.6.7) y dos de seguridad, y carga lo decidido por delegación (ítems a, b, d, e y g); la PR lleva `requiere-humano`.
- **T1-317 es humana:** depende de T1-310, humana (ninguna automática depende de una humana, ADR 0012 §1), y es de seguridad (agotamiento de recursos) sobre rutas que suben a COMPLIANCE. Que los tests existentes del límite no cambien es criterio; si alguno tuviera que cambiar, ya es humana.
- **T1-318 depende también de T1-313:** las dos tocan `src/http/constatacionDelReclamo.test.ts` y la segunda comprobación de `adjuntarActaDeConstatacion`. La decisión de d cambia solo contra qué fecha se mide el acta; la línea de base con que `calificarReclamo` da el escudo del 9.6.7 sigue siendo la del bien (lo dice T1-318).
- **Ítem e, verificado en el código:** con un registro repetido en la secuencia s y un anclaje en s, `contrastar` ya marcó s al pasar la primera copia (`terceros.ts:492`) y la segunda copia devuelve `rota(Math.min(secuencia, esperada), …)` (`terceros.ts:516`) con `primerError.secuencia` = s y `ultimoAnclajeContrastado` = s; la SPEC (línea 69) pide el último anterior. Con los otros motivos el registro fallido no se llegó a contrastar y el valor ya es el correcto. Va a T1-314 (misma función y archivo, humana, depende de T1-291). Al leer `terceros.test.ts` apareció además el test de T1-291 «REQ-PLA-003: lo que se audita no cambia: el resultado registrado no trae la secuencia del anclaje», que T1-314 no nombraba entre los que cambian: quedó en sus Notas.
- **Ítem g:** las marcas no llaman a `GetObjectRetention` en `versionesDe` (`almacen.ts`, rama `if (marcaDeBorrado)`): cuestan en el listado, no en las retenciones. T1-315 lo dice así.
- **Ítems c y f** van a la sección e, no a tarea (c por la decisión de la sesión; f es deuda técnica de un test). Arreglar f cambia los asserts de un test existente: lo hace o lo aprueba una persona.
- **Parte no cargada del ítem a → T1-319:** primero quedó como fila de la sección e; la sesión de revisión, por delegación de Lorenzo, la pasó a tarea de `apps/api` en esta misma PR, como seguridad (agotamiento de recursos). Reusa el gancho de `preParsing` de T1-317 (tope de tamaño y en curso por usuario, no la ventana; lo justifica T1-319) y las Notas de T1-317 piden diseñarlo para extenderlo. Al verificar las citas aparecieron también las dos rutas del inventario inicial con `bodyLimit: limiteDelPdf` (`modulos/bienes/src/http/index.ts:776` y `:804`), que la fila no nombraba: entran en T1-319.
- **Ajustes de la revisión de T1-317 y T1-319 (sesión de revisión, por delegación de Lorenzo):** T1-319 suma a su lista exacta las dos rutas de la constatación (`modulos/bienes/src/http/index.ts:928` y `:998`), que ya contaban para el tope común, y dice cómo se combinan con T1-317 (los dos topes; el común en curso es uno solo, compartido); su ejemplo de tráfico pasa de la `preValidation` del alta (`modulos/trafico/src/http/index.ts:70`, ruta sin `bodyLimit` propio, fuera del tope) a la comunicación con constancia (`:118`), cuyo 404 y 403 salen de `registrarComunicacion` (`aplicacion/decisiones.ts:441` a `:443`). T1-317 aclara qué 403 no cuenta: solo el 401 y el 403 de `onRequest` (`plataforma/identidad/src/plugin.ts:166`); el 404 por alcance del reclamo sale de `reclamoParaEscribir` (`constatacionDelReclamo.ts:98`), después de parsear, y cuenta, con test. T1-319 queda alineada. Segunda revisión: T1-317 aclara que en la práctica el alcance da 404 (`exigir` da 403 solo por rol, ya comprobado en `onRequest`), y el test de T1-319 fija el 404 de la comunicación de tráfico fuera de alcance, sin dejarlo abierto a «404 o 403».
- Ids: T1-316 a T1-319. El siguiente libre es T1-320.
