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

Cargar lo que quedó pendiente de las PR #406 a #418: las tareas nuevas, las decisiones del 2026-12-22 y del 2026-12-23, y las filas del registro de la revisión final. La #412 (datos de prueba) se integra después de esta.

## Criterio de aceptación

- Existen las tareas T1-377 a T1-382 y T1-384 a T1-394.
- `plan/decisiones.md` y la sección a del handoff tienen las cinco decisiones de la sesión de revisión que faltaban, tres del 2026-12-22 y dos del 2026-12-23, con su cita.
- El handoff tiene las filas de la marca `entorno=produccion`, de las `ARCHIVOS_*` del worker y del hook de pre-commit (sección c), lo que falta antes de producción (sección d) y la deuda técnica (sección e).
- REQ-STC-002 dice lo que decidió el ADR 0019.
- `plan/revision-final.md` tiene una fila por cada PR integrada con su nota desde el 2026-12-22: #234, #406, #407, #408, #409, #410, #413 y #415. Las de #412, #414, #416, #417 y #418 las carga la PR de plan que sigue.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-377](T1-377-identidad-usuarios-del-realm-de-desarrollo-con-los-cargos-que-firman-el-expediente.md), [T1-378](T1-378-red-crm-app-escribe-en-la-red-lo-que-piden-las-rutas-de-red-ferroviaria.md), [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) y [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md): lo que falta para que los datos de prueba tengan la red y un expediente firmado.
  - [T1-381](T1-381-bienes-la-lectura-del-inventario-y-del-reclamo-no-muestra-la-clave-ni-la-version-del-pdf.md): la clave y la versión de los PDF dejan de salir en las lecturas.
  - [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md): los cambios de extensión de la red, con el acto del Concedente y la confirmación de otro usuario.
  - [T1-384](T1-384-sucesos-la-investigacion-del-suceso-es-un-dato-aparte-de-su-estado.md): la investigación del suceso, como dato aparte de su estado.
  - [T1-385](T1-385-api-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md) y [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md): la API y el worker no arrancan en producción sin la marca.
  - [T1-387](T1-387-stc-prioridad-alta-avisa-lo-vencido-y-la-linea-sin-sistema-antes-de-la-tdp.md), [T1-388](T1-388-trafico-prioridad-alta-avisa-el-plazo-vencido-y-toda-linea-de-la-concesion.md), [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) y [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md): **prioridad alta**. Los avisos de STC y tráfico cubren lo vencido y toda la concesión, y le llegan a una persona. Van antes que cualquier otra tarea de esos módulos y que las de pantallas: por eso T2-60 y T2-05 pasan a depender de ellas.
  - [T1-393](T1-393-bienes-prioridad-alta-la-conciliacion-de-fotos-no-marca-nada-si-el-almacen-no-es-el-correcto.md): **prioridad alta**, antes del primer despliegue a producción. La conciliación de fotos no marca nada si el almacén no es el correcto.
  - [T1-391](T1-391-red-ferroviaria-pasos-a-nivel-cercanos-de-varias-ubicaciones-en-una-consulta.md), [T1-392](T1-392-sucesos-la-recurrencia-del-tablero-pide-los-pasos-a-nivel-en-lote.md) y [T1-394](T1-394-sucesos-un-cursor-invalido-responde-siempre-400.md): la recurrencia en lote y el código del cursor inválido.
- **Tareas cambiadas:** [T1-372](T1-372-bienes-la-verificacion-de-la-constatacion-del-reclamo-mira-el-historial-de-la-clave-de-cada-pdf.md) suma el PDF sin huella; [T1-376](T1-376-datos-de-prueba-bienes-ambiente-acceso-peaje-trafico-y-stc.md) usa la misma admisión que T1-375, porque la comparación tabla por tabla se descartó.
- Las filas de la #407 y la #408 van en el tema 4, el más cercano: ninguno habla de quién aprueba en el proyecto. La fila de la #408 se escribió desde sus Notas, porque su tarea no trae la sección.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base. Es el más cercano: lo de más peso es quién puede escribir la red de la concesión.
- **Prioridad:** alta
- **Qué cambió:** se cargan diecisiete tareas y cinco decisiones tomadas por delegación: quién carga y quién cambia la red; que los roles externos no ven la clave ni la versión de un PDF; que un PDF sin huella cuenta como alterado; cuándo está en curso y cuándo concluye la investigación de un suceso; y que lo vencido en STC y tráfico avisa cada día hábil. El criterio de REQ-STC-002 pasa a decir lo que decidió el ADR 0019. Cambia el texto de T1-372 y de T1-376. No cambia código.
- **Por qué es sensible:** esas decisiones tienen efecto legal (contrato 5.2.1 inc. 7, 5.4.2, 6.2.1, 6.3, 7.6.4, 7.7.2 y 9.6.7) y guían lo que se va a construir.
- **Qué mirar:** ¿está bien que el concesionario cargue solo la red inicial hasta el Acta de TdP, y que después todo cambio de extensión necesite el acto del Concedente y la confirmación de otra persona? ¿Está bien que, con operador, la investigación concluya recién cuando el informe conjunto se presenta a la AC? ¿Quién va a crear la marca `entorno=produccion` en el despliegue?
- **Si está mal:** se cambia la fila en `plan/decisiones.md` y la tarea antes de que se construya; si ya se construyó, se abre otra tarea.
