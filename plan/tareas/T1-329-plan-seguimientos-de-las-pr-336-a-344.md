---
id: T1-329
titulo: Plan: seguimientos de las PR #336 a #344 (aviso nuevo, bienes afectados al editar el suceso, e2e, pie de error compartido, conciliación de cargas de evidencia y limpieza del entorno de pruebas)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan lo que dejaron las PR #336 a #344 del 2026-12-15 (sus Notas, sus revisiones y las fallas de CI), y lo que se vio del entorno de pruebas compartido. Las #336 (T1-223), #337 (T1-140), #339 (T1-137), #340 (T1-105) y #344 (T1-154) ya están integradas en `desarrollo` (`60d08e7`): las citas van al código integrado. Las #341 (T1-308), #342 (T1-319) y #343 (T1-129) todavía no: sus citas van a la rama `tarea/<id>` de cada una. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, una por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md) (`modulos/sucesos`, **humana**, depende de T1-105): los criterios de T1-105 que chocan con asserts existentes de `AvisoNuevo.test.tsx`: el alta con 5xx o sin red dice que no se pudo confirmar y verifica antes de reenviar (clave de idempotencia con ADR `Propuesta`, o búsqueda del alta); el primer «Ahora» se nombra por su campo; «Reintentar» tras un 409 no reenvía la misma versión; y una sola vía de anuncio por falla. Nombra los tests que cambian (`:150`, `:284`, `:335`, `:365`, `:412`, `:464`, `:622` y, según la opción, `:191`, `:206`, `:324` y `:341`). De la #340.
  - [T1-328](T1-328-sucesos-editar-la-fecha-o-la-linea-de-un-suceso-con-bienes-afectados-no-deja-bienes-mal-ubicados.md) (`modulos/sucesos`, automática, depende de T1-137): editar la línea o la fecha civil de un suceso con bienes afectados no deja los bienes con la ubicación vieja: 409 con código propio o reubicación en la misma transacción (los bienes son inalterables en la base: reubicar pide migración); la tarea elige. De la #339.
  - [T1-330](T1-330-web-e2e-del-foco-no-tapado-del-aviso-nuevo-a-390-px-y-del-orden-del-dia-del-parte-diario-a-375-px.md) (`apps/web`, automática, depende de T1-105 y T1-154): e2e del aviso nuevo a 390 px (WCAG 2.4.11: el último control enfocado queda dentro de la ventana y sin tapar) y del orden del día del parte diario a 375 px. De las #340 y #344.
  - [T1-331](T1-331-ui-exportar-el-pie-de-error-de-campo-y-el-giro-de-carga-para-controles-propios.md) (`plataforma/ui`, automática): exportar el pie de error de `Campo` con su ícono y el giro de carga de `Boton`. De la #340.
  - [T1-332](T1-332-sucesos-el-aviso-nuevo-usa-el-pie-de-error-y-el-giro-de-carga-de-crm-ui.md) (`modulos/sucesos`, automática, depende de T1-331): reemplazar `IconoDeError` y `PieDeCampo` de `comun.tsx` y el `IconoDeCarga` de `AvisoNuevo.tsx` por los exports. De la #340.
  - [T1-333](T1-333-web-el-e2e-del-boton-de-cierre-del-aviso-flotante-mide-despues-de-la-animacion.md) (`apps/web`, automática): `tactil.spec.ts:109` mide después de la animación `flotante-entra` (o con `reducedMotion`), sin tocar el assert ni el título. Falla de CI de la #338.
  - [T1-334](T1-334-sucesos-conciliar-las-cargas-de-evidencia-sin-evidencia-desde-una-tarea-del-worker.md) (`modulos/sucesos`, automática, depende de T1-129): conciliación de las cargas de evidencia sin evidencia con una tarea del worker exportada por el módulo. T1-136 no lo cubre. De la #343.
  - [T1-335](T1-335-archivos-los-minio-de-prueba-de-corridas-cortadas-se-limpian-al-arrancar.md) (`plataforma/archivos`, **humana**): los MinIO de prueba de corridas cortadas se etiquetan con hora y dueño y se limpian al arrancar.
  - [T1-336](T1-336-db-las-bases-de-prueba-de-corridas-cortadas-se-limpian-al-arrancar.md) (`plataforma/db`, **humana**: cambia el assert de `pruebas.test.ts:38`): las bases `crm_prueba_*` y `crm_plantilla_test_*` de corridas cortadas llevan la hora en el nombre y se limpian al arrancar; las que no la llevan no se tocan.
- [T1-257](T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md): el criterio «La composición pasa el proveedor perezoso, y un test lo exige» dice que la composición pasa el proveedor de anclajes a `verificarParaTerceros` y que lo exige T1-308 (PR #341, todavía sin integrar), con nota de ajuste.
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección e (deuda técnica): catorce filas al final: el timeout de `arranque.test.ts:98` en CI (#340), `ciclo.test.ts:96`, REQ-BIE-005 «dos corridas en paralelo» y REQ-PLA-002 de `plantilla.test.ts:126` bajo carga; de la #337, el test de 2.5.3 que normaliza espacios y los tests de componente sin axe; de la #344, las reglas sin uso de `sucesos.css` y la huella completa como texto visible; de la #341, el BOM sin test en `validarContenido` y la guarda del proveedor probada solo con `cnrt`; de la #339, la lectura del historial auditada en el `GET` sin motivo; de la #340, el estilo atenuado de «Reintentar» sin test y el JSDoc de `BotonReintentar` fuera de lugar; y la línea de T1-310 en `docs/arquitectura.md:269`, que corrige la #342.
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- Notas de [T1-105](T1-105-sucesos-aviso-nuevo-accesible.md) (PR #340), [T1-137](T1-137-sucesos-danos-y-arrollamientos-acotados.md) (PR #339), [T1-154](T1-154-sucesos-expediente-parte-y-registro-accesibles.md) (PR #344) y [T1-140](T1-140-sucesos-datos-reservados-por-seccion-y-telefonos-accesibles.md) (PR #337); revisiones de las PR #337 a #344; fallas de CI de las #338 y #340 (run 49622995550); estado del servidor de desarrollo compartido el 2026-12-15.
- Código leído en `origin/desarrollo` (`60d08e7`): `modulos/sucesos/src/web/AvisoNuevo.tsx`, `AvisoNuevo.test.tsx`, `comun.tsx`, `estilos.test.ts`, `sucesos.css`, `parte.css`, `ExpedienteDelSuceso.tsx`, `DetalleDelSuceso.test.tsx`; `modulos/sucesos/src/aplicacion/danos.ts`, `sucesos.ts`, `arrollamientos.ts`, `src/http/index.ts`, `src/http/danos.test.ts`, `src/worker.ts` y `db/migraciones/0013` y `0021`; `modulos/bienes/src/worker.ts` y `aplicacion/conciliacionDeFotos.ts`; `plataforma/ui/src/componentes/Campo.tsx`, `Boton.tsx`, `EstadoError.tsx`, `src/avisos/avisos.css` y `src/sinConexion/cola.ts`; `plataforma/archivos/src/pruebas.ts`; `plataforma/db/src/pruebas.ts`, `plantilla.ts` y `plantilla.test.ts`; `apps/web/e2e/tactil.spec.ts`, `sucesos.spec.ts`, `cuenta.spec.ts` y `apps/web/playwright.config.ts`; `apps/api/src/arranque.test.ts`; `plataforma/eventos/src/ciclo.test.ts`; `docs/arquitectura.md` y `docs/automatizacion.md`. En las ramas sin integrar: `origin/tarea/T1-129` (`a194b3a`): `modulos/sucesos/db/migraciones/0022-cargas-de-evidencia.sql`, `src/aplicacion/evidencias.ts` y la tarea; `origin/tarea/T1-308` (`7211bb5`): `plataforma/auditoria/src/terceros.ts`, `terceros.test.ts`, `anclajes.ts` y `anclajes.test.ts`; `origin/tarea/T1-319` (`922c685`): `docs/arquitectura.md`.

## Notas

- **Ids fijos:** T1-327 y T1-328 ya los citan las Notas integradas de T1-105 y T1-137. El siguiente libre es T1-337.
- **Humanas:** T1-327 cambia asserts de tests existentes (y su opción de idempotencia pide un ADR); T1-335 es `plataforma/archivos`, zona marcada; T1-336 cambia el assert del nombre de la base en `plataforma/db/src/pruebas.test.ts:38`. Ninguna automática depende de una humana: T1-332 toca los mismos archivos que T1-327 pero no depende de ella (conviene tomarlas en serie); T1-334 depende de T1-129, automática.
- **Ya hecho, no se repite:** los dos «Ahora» ya tienen nombres distintos desde la #340 («Ahora» y «Ahora en la hora de conocimiento»): T1-327 pide solo que el primero nombre su campo. Los MinIO de prueba ya llevan la etiqueta `crm.pruebas=archivos` (`plataforma/archivos/src/pruebas.ts:104-105`): T1-335 suma hora y dueño y la limpieza.
- **T1-334 y T1-136:** T1-136 (`apps/api`, humana) solo pasa el almacén y el tamaño máximo a los plugins; no concilia nada, así que no se le suma el criterio. Registrar la tarea de conciliación en `apps/worker` necesita el almacén del worker (T1-207, humana): se abre cuando T1-334 se integre.
- **T1-335 y T1-336** van separadas por la regla de un módulo por tarea; las dos son humanas (la de bases por el assert del nombre).
- **Filas de PR sin integrar (#341 y #342):** se anotan en la sección e con la rama, sin tocar sus tareas ni sus ramas.
- La fila de `plantilla.test.ts:126` repite un hallazgo de la sección e (2026-11-28): se suma para dejar constancia de que volvió a fallar, sin editar la existente. Las filas nuevas van al final de la tabla, sin reordenar.
