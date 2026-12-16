---
id: T1-339
titulo: Plan: seguimientos de las PR #341 a #353 (reloj de recepción de los topes, ramales del aviso nuevo, páginas de sucesos, señal de la lectura de anclajes y deuda técnica)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones de las PR #341 a #353 del 2026-12-15 y 2026-12-16 y la sesión de revisión sobre la #342. Todas están integradas en `desarrollo` (`ebe2311`) salvo la #347 (T1-131), cuyas citas van a `origin/tarea/T1-131` (`03dcdff`). No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, una por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-340](T1-340-api-el-reloj-de-recepcion-del-cuerpo-se-desarma-al-responder-y-no-corta-la-conexion-keep-alive.md) (`apps/api`, **humana**, depende de T1-319): el reloj de recepción de `topesAntesDeParsear` se desarma en `onResponse` y `onRequestAbort`, y al vencer solo destruye la conexión si el pedido sigue recibiendo; test `REQ-PLA-010` con keep-alive (tras un 415 sin leer el cuerpo, un segundo pedido por la misma conexión pasado el plazo termina bien). Hallazgo medio de la sesión de revisión sobre la #342.
  - [T1-341](T1-341-sucesos-un-refetch-fallido-de-los-ramales-no-desmonta-el-aviso-nuevo.md) (`modulos/sucesos`, automática, depende de T1-131): `AvisoNuevo` elige la rama de error de los ramales solo si no hay datos; test de componente con un refetch fallido que conserva el resultado. Preexistente, de la #347.
  - [T1-342](T1-342-sucesos-los-tests-de-las-paginas-fijan-paginasdelmodulo-y-se-quita-el-export-paginas.md) (`modulos/sucesos`, **humana**: cambia asserts de `src/web/index.test.ts:29`, `:36` y `:40-41`, y el import de `:4`): los asserts pasan a `paginasDelModulo` y se quita el export `paginas`. Hallazgo medio de la #351.
  - [T1-343](T1-343-auditoria-el-proveedor-de-anclajes-pasa-su-senal-a-la-lectura-y-la-aborta-al-vencer.md) (`plataforma/auditoria`, **humana**, depende de T1-308): `proveedorDeAnclajes` le pasa una señal propia a `leer` y la aborta al vencer `plazoMs`. De la #341.
- [T1-257](T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md) (bloqueada): la composición arma el proveedor con `(signal) => leerAnclajes(almacenDeAnclas, { signal })` y la señal del proveedor; dice que tiene que pasarle el proveedor a `verificarParaTerceros`; citas de T1-308 a `desarrollo`; suma T1-343 a `depende`; nota «Ajustada por T1-339».
- [T1-141](T1-141-sucesos-convenios-y-estado-de-situacion-reproducibles-al-corte.md): nota «Ajustada por T1-323», que pedía el criterio de T1-323 y la #349 no podía escribir.
- [T1-144](T1-144-sucesos-estado-de-situacion-con-emision-transaccional.md): el enlace de «Fuentes» al ADR 0012 apunta al archivo real, y una nota «Ajustada por T1-339» dice que `Transaction<unknown>` no compila y hace falta `Transaction<any>` con `biome-ignore` (lo que hizo T1-143). De la #350.
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección e: catorce filas al final. De la #341, la SPEC de `proveedorDeAnclajes` sin `plazoMs`; de la #343, el párrafo de T1-129 en `docs/arquitectura.md:406`; de la #346, las comprobaciones de retención y tipo después de descargar y el tipo con parámetros o mayúsculas sin test; de la #348 (preexistente), `versionesDe` sin `maximoDePaginas`; de la #351, `Consultas` fuera de la grilla al cargar o fallar, el `encodeURIComponent` sin fijar, los dos enlaces al suceso y la sección de `Consultas` dentro de la de `Indicadores`; de la #352, el caso de la 0024 con solo la alerta de por vencer y la carrera y el borde de la marca; de la #353, el `toHaveURL` de la miga y el ayudante repetido; y el posible seguimiento de la #349 sobre el estado de situación, **descartado** con la evidencia.
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones de las PR #341 (T1-308), #342 (T1-319, y la sesión de revisión sobre ella), #343 (T1-129), #346 (T1-285), #347 (T1-131), #348 (T1-315), #349 (T1-323), #350 (T1-144), #351 (T1-159), #352 (T1-324) y #353 (T1-161).
- Código leído en `origin/desarrollo` (`ebe2311`): `apps/api/src/topesAntesDeParsear.ts`; `plataforma/auditoria/src/anclajes.ts`, `anclajes.test.ts`, `terceros.ts`, `terceros.test.ts`, `src/index.ts` y `SPEC.md`; `plataforma/archivos/src/almacen.ts`, `anclas.ts` y `s3.ts`; `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` y su test; `modulos/sucesos/src/web/AvisoNuevo.tsx`, `AvisoNuevo.test.tsx`, `TableroDeSucesos.tsx`, `DetalleDelSuceso.test.tsx`, `index.ts` e `index.test.ts`; `modulos/sucesos/src/aplicacion/tablero.ts`, `sucesos.ts` y `evidencias.ts`; `modulos/sucesos/db/migraciones/0024-relojes-de-24-horas-sin-vencidos-alertados.sql` y `src/db/migracion0024.test.ts`; `apps/web/e2e/sucesos.spec.ts`, `apps/web/src/main.tsx` y `src/modulos.ts`; `docs/arquitectura.md`. En `origin/tarea/T1-131` (`03dcdff`): `modulos/sucesos/src/web/AvisoNuevo.tsx` y la tarea.

## Notas

- **Ids:** el siguiente libre era T1-340 (`plan/tareas` llegaba a T1-338 y no hay ramas `tarea/T1-34x`).
- **Humanas:** T1-340 (`apps/api`, topes de seguridad, como T1-317 y T1-319), T1-342 (cambia asserts existentes) y T1-343 (`plataforma/auditoria`). La única automática nueva, T1-341, depende de T1-131, automática.
- **T1-343 en lugar de un criterio de T1-257:** la revisión de la #341 pedía sumar a T1-257 que la lectura de anclajes tenga señal obligatoria y que el proveedor aborte la suya al vencer. El proveedor es de `plataforma/auditoria` y T1-257 de `apps/api` (un solo módulo por tarea): el cambio del proveedor va en T1-343 y T1-257 solo pasa su señal en la composición, con T1-343 en `depende` (las dos humanas). T1-257 sigue `bloqueada`, no hecha.
- **Ya estaban, no se repiten:** las dos filas de la #341 sobre el BOM sin test en `validarContenido` y la guarda del proveedor probada solo con `cnrt` ya están en la sección e (las sumó [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md) con la rama; las líneas siguen iguales en `desarrollo`: `anclajes.ts:128` y `terceros.test.ts:1188`). Que la composición de `apps/api` tiene que pasar el proveedor ya lo decía T1-257 (ajuste de T1-329); acá solo se actualiza la cita.
- **T1-143** está `lista` (la #354 la dejó así, con T1-337 en `depende`) y ya anota `Transaction<any>`: no se toca.
- **Citas corregidas respecto de las notas de la revisión:** `AvisoNuevo.tsx:91` es `:90` en `desarrollo` (`:91` en `tarea/T1-131`); `conciliacionDeFotos.ts:134-160` pasa a `:147` (la lectura) y `:166-179` (retención y tipo); `TableroDeSucesos.tsx:373` es el encabezado de la sección de `Consultas` dentro de `:365-407`; el párrafo de T1-129 en `docs/arquitectura.md` es `:406`; `anclajes.ts:309` es `:310` (la llamada a `leer()`; el temporizador, `:303-309`); el `href` de `DetalleDelSuceso.test.tsx` es `:785`. Las demás coinciden.
- **Posible seguimiento de la #349, descartado:** `datosAlCorte` (`tablero.ts:353-382`) no usa una foto: lee la fila actual del suceso con `condicionDe` y la línea actual, después de `exigirLinea`. Queda como fila de la sección e con la evidencia.
- Suma T1-344 (`plataforma/auditoria`, humana): la carrera del ayudante `sesionesFrenadasPor` de `ancla.test.ts`, que se vio en el CI de la #357.
