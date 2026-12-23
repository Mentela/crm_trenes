---
id: T1-383
titulo: Plan: seguimientos de los datos de prueba y primeras filas de la revisión final
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que quedó pendiente de las PR #406, #407, #408, #410 y #412: las tareas nuevas, las decisiones del 2026-12-22 y las filas del registro de la revisión final. La #412 (datos de prueba) se integra después de esta.

## Criterio de aceptación

- Existen las tareas T1-377 a T1-382 y T1-384 a T1-386.
- `plan/decisiones.md` y la sección a del handoff tienen las tres decisiones de la sesión de revisión del 2026-12-22 que faltaban, con su cita.
- El handoff tiene la fila de la marca `entorno=produccion` y la del hook de pre-commit (sección c), y la deuda técnica (sección e).
- `plan/revision-final.md` tiene una fila por cada PR integrada desde el 2026-12-22: #234, #407, #408, #409 y #410.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-377](T1-377-identidad-usuarios-del-realm-de-desarrollo-con-los-cargos-que-firman-el-expediente.md), [T1-378](T1-378-red-crm-app-escribe-en-la-red-lo-que-piden-las-rutas-de-red-ferroviaria.md), [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) y [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md): lo que falta para que los datos de prueba tengan la red y un expediente firmado.
  - [T1-381](T1-381-bienes-la-lectura-del-inventario-y-del-reclamo-no-muestra-la-clave-ni-la-version-del-pdf.md): la clave y la versión de los PDF dejan de salir en las lecturas.
  - [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md): los cambios de extensión de la red, con el acto del Concedente y la confirmación de otro usuario.
  - [T1-384](T1-384-sucesos-un-suceso-con-la-investigacion-abierta-pasa-a-en-investigacion.md): el estado «en investigación».
  - [T1-385](T1-385-api-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md) y [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md): la API y el worker no arrancan en producción sin la marca.
- **Tareas cambiadas:** [T1-372](T1-372-bienes-la-verificacion-de-la-constatacion-del-reclamo-mira-el-historial-de-la-clave-de-cada-pdf.md) suma el PDF sin huella; [T1-376](T1-376-datos-de-prueba-bienes-ambiente-acceso-peaje-trafico-y-stc.md) usa la misma admisión que T1-375, porque la comparación tabla por tabla se descartó.
- Las filas de la #407 y la #408 van en el tema 4, el más cercano: ninguno habla de quién aprueba en el proyecto. La fila de la #408 se escribió desde sus Notas, porque su tarea no trae la sección.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base. Es el más cercano: lo de más peso es quién puede escribir la red de la concesión.
- **Prioridad:** alta
- **Qué cambió:** se cargan nueve tareas y tres decisiones tomadas por delegación: quién carga y quién cambia la red, que los roles externos no ven la clave ni la versión de un PDF, y que un PDF sin huella cuenta como alterado. Cambia el texto de T1-372 y de T1-376. No cambia código.
- **Por qué es sensible:** esas decisiones tienen efecto legal (contrato 5.4.2, 6.2.1, 6.3 y 9.6.7) y guían lo que se va a construir.
- **Qué mirar:** ¿está bien que el concesionario cargue solo la red inicial hasta el Acta de TdP, y que después todo cambio de extensión necesite el acto del Concedente y la confirmación de otra persona? ¿Quién va a crear la marca `entorno=produccion` en el despliegue?
- **Si está mal:** se cambia la fila en `plan/decisiones.md` y la tarea antes de que se construya; si ya se construyó, se abre otra tarea.
