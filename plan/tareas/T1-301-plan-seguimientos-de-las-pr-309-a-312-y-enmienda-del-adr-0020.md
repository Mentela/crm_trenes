---
id: T1-301
titulo: Plan: seguimientos de la revisión de las PR #309 a #312 y enmienda del punto 1 del ADR 0020 (el ancla en dos pasos)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejó la sesión de revisión del 2026-12-14/15 sobre las PR #309 (T1-296, plan, `832a62f`), #310 (T1-234), #311 (T1-283) y #312 (T1-277, `2be8b44`), con sus revisiones independientes, y la enmienda del punto 1 del ADR 0020, aceptada por delegación. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas existentes ajustadas, con criterios verificables:
  - [T1-285](T1-285-bienes-la-conciliacion-de-fotos-exige-retencion-compliance-y-el-tipo-de-la-intencion.md): la mínima sale de `retencionMinimaDesde(modificadoEn)` menos `TOLERANCIA_DE_LA_RETENCION_MS`, con tests de la función pura en el borde; la cita «`almacen.ts`, líneas 112 a 114» pasa a citar el símbolo; la documentación de `@crm/archivos` va en T1-305 (revisión independiente de la #311).
  - [T1-299](T1-299-bienes-la-conciliacion-de-pdf-del-acta-distingue-borrado-huella-distinta-y-subida-tardia.md): la huella que decide `asentada`, `huella-distinta` y `borrada-con-retencion` es la recalculada con `leer`, no el metadato de HEAD (medio); una `fallida` reexaminada que sigue ausente no se reporta ni se audita de nuevo, sin tocar los asserts de la #307 (bajo).
  - [T1-300](T1-300-bienes-una-foto-ocupada-por-otra-corrida-no-queda-sin-conciliar.md): `lock_timeout` y plazo para la E/S al almacén con el candado tomado, con tests (medio); un solo reintento por foto y corrida, y el orden canónico citado bien (bien `FOR SHARE`, candado, foto) (bajos).
  - [T2-83](T2-83-api-montar-boletines-y-stc.md): cablea el puerto de huella de T2-69 con `leerAnclajes()` sobre el almacén de anclas de solo lectura, con su test; depende suma T2-69 y T1-288.
  - [T2-84](T2-84-worker-registrar-boletines-y-stc.md): la exportación de STC es una ruta de la API (T2-69), así que el worker no recibe el puerto de huella; test de que ninguna fábrica lo pide; depende suma T2-69.
  - [T1-277](T1-277-auditoria-adr-de-compromiso-con-clave-para-las-anclas-sin-revelar-la-cola-de-depurados.md): nota de enmienda en Notas (la nota «Hecho» describía la transacción única; se conserva tal cual).
- Tareas nuevas:
  - [T1-302](T1-302-auditoria-seguimientos-del-ancla-en-dos-pasos.md) (`plataforma/auditoria`, humana, depende de T1-277): test de un registro de la cola nueva alterado entre la foto y `tomar_cabeza()` que no se ancla ni se publica; título corregido del test que prometía «cola rota»; `setIsolationLevel("read committed")` explícito en `agregarRegistroDeAncla`; `docs/arquitectura.md` y el título del test del reintento con el diseño en dos pasos (revisión de la #312, un medio y dos bajos).
  - [T1-303](T1-303-red-ferroviaria-el-puerto-de-consultas-de-red-lee-tramos-y-situaciones-como-crm-app.md) (`modulos/red-ferroviaria`, automática, depende de T1-02, T1-06, T1-07 y T1-08): `crearConsultasDeRed().tramo` probado con `crm_app` sobre tramos, situaciones, responsables y capas (preexistente de la revisión de la #310).
  - [T1-304](T1-304-bienes-las-tareas-del-worker-corren-con-crm-worker-y-la-lista-de-rutas-que-escriben-no-se-desactualiza.md) (`modulos/bienes`, humana, depende de T1-234): las tres tareas del worker probadas con `crm_worker` (no `crm_app`); la lista de rutas que escriben comparada con las del plugin; centinela de la conexión del plugin (revisión de la #310).
  - [T1-305](T1-305-archivos-la-documentacion-de-retencionminimadesde-admite-la-tolerancia-de-quien-concilia.md) (`plataforma/archivos`, humana, depende de T1-283): `SPEC.md` y JSDoc de `retencionMinimaDesde` con la tolerancia de quien concilia (revisión independiente de la #311; va aparte de T1-285 por la regla de un módulo por tarea).
- [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md): punto 1 enmendado por delegación (2026-12-15): verificación en una foto de solo lectura más una transacción corta READ COMMITTED con `tomar_cabeza()` que verifica entera la cola nueva; el texto original queda citado en «Enmienda del 2026-12-15» y el estado lo menciona.
- `plan/decisiones.md`, «Aceptadas por delegación», y `plan/handoff-cierre.md`, sección a: una fila de la enmienda cada uno, junto a las del ADR 0020.
- `plan/handoff-cierre.md`, sección e: `comprobarRegistro` devuelve `despues.sal` de un registro de ancla (uso interno, ADR 0020, punto 3; endurecimiento defensivo, nit de la #312).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Mensajes de la sesión de revisión del 2026-12-14/15 sobre la PR #309 (T1-296, `832a62f`), la PR #310 (T1-234), la PR #311 (T1-283) y la PR #312 (T1-277, `2be8b44`); revisiones independientes de la #311 (tolerancia de la retención) y de la #312.
- `origin/desarrollo` (`d7803b3`, la #312 integrada): `plataforma/auditoria/src/verificar.ts` y `src/ancla.test.ts`; `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts`, `observaciones.ts` y `comun.ts`; `modulos/bienes/src/worker.ts`; `modulos/red-ferroviaria/src/consultas.ts`; `plataforma/archivos/src/almacen.ts` y `SPEC.md`; `plan/tareas/T2-69-stc-aviso-de-cambio-prueba-y-acceso.md`.

## Notas

- **Humana:** crea tareas de zonas marcadas (`plataforma/auditoria`, `plataforma/archivos`), enmienda un ADR aceptado y la PR lleva `requiere-humano`.
- **Vigilancia, sin tarea:** el test «REQ-PLA-003: pedidos en paralelo no toman todo el pool» (`plataforma/auditoria/src/terceros.test.ts`) se marcó como posible intermitente después de la #312, que suma escrituras concurrentes en los tests del ancla. El CI de la #312 pasó. Si vuelve a fallar en CI, se abre una tarea de `plataforma/auditoria` (humana) con la falla y su causa.
- La corrección del ítem de las tareas del worker de bienes (se prueban con `crm_worker`, no con `crm_app`) se tomó de la misma sesión y está en T1-304.
- Ids: T1-301 a T1-305. El siguiente libre es T1-306.
