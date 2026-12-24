---
id: T1-399
titulo: Plan: seguimientos de las PR 422 a 429
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que dejó la revisión de las PR #422 a #429: diez tareas nuevas, cambios en cinco que ya existían, una decisión del dominio y las filas de la revisión final de las PR #419 a #421 y #423 a #429.

## Criterio de aceptación

- Existen las tareas T1-400 a T1-409.
- `plan/decisiones.md` y la sección a del handoff tienen cuándo concluye una investigación, con su cita, y las filas del 2026-12-23 dicen que quedaron reemplazadas en ese punto.
- `plan/revision-final.md` tiene una fila por cada una de las PR #419, #420, #421 y #423 a #429.
- El handoff tiene lo que falta antes de producción (sección d) y la deuda técnica (sección e).
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-400](T1-400-bienes-prioridad-alta-la-conciliacion-de-los-pdf-del-acta-no-marca-nada-si-el-almacen-no-es-el-correcto.md): Bienes: prioridad alta: la conciliación de los PDF del acta no marca nada si el almacén no es el correcto.
  - [T1-401](T1-401-red-corregir-el-nombre-de-una-linea-un-ramal-o-una-estacion.md): Red: corregir el nombre de una línea, un ramal o una estación.
  - [T1-402](T1-402-datos-de-prueba-la-aplicacion-puede-leer-la-marca-de-pruebas.md): Datos de prueba: la aplicación puede leer la marca de pruebas.
  - [T1-403](T1-403-api-con-una-marca-que-no-se-puede-leer-no-arranca-en-ningun-modo.md): API: con una marca que no se puede leer no arranca en ningún modo.
  - [T1-404](T1-404-identidad-el-subcontratista-de-desarrollo-ve-el-ramal-c3.md): Identidad: el subcontratista de desarrollo ve el ramal c3.
  - [T1-405](T1-405-sucesos-un-convenio-de-pasajeros-cuenta-como-operador-en-la-investigacion-y-en-el-cierre.md): Sucesos: un convenio de pasajeros cuenta como operador en la investigación y en el cierre.
  - [T1-406](T1-406-sucesos-presentar-a-la-cnrt-una-version-corregida-del-informe-conjunto.md): Sucesos: presentar a la CNRT una versión corregida del informe conjunto.
  - [T1-407](T1-407-web-el-e2e-del-tablero-recorre-el-filtro-de-investigacion.md): Web: el e2e del tablero recorre el filtro de investigación.
  - [T1-408](T1-408-eventos-una-base-de-pruebas-no-entrega-webhooks.md): Eventos: una base de pruebas no entrega webhooks.
  - [T1-409](T1-409-worker-pasa-el-tope-de-tamano-a-la-conciliacion-de-los-pdf-del-acta.md): Worker: pasa el tope de tamaño de archivo a la conciliación de los PDF del acta.
- **Tareas cambiadas:**
  - [T1-74](T1-74-sucesos-informe-conjunto-y-fuerza-mayor.md): dice dónde se guarda la presentación del informe conjunto y va por delante, porque sin ella ninguna investigación con operador puede concluir.
  - [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md): espera a T1-401.
  - [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md): suma el relevamiento conjunto cerrado, el inventario inicial con su acta y los bienes con la red cargada, que T1-376 no pudo cumplir.
  - [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md): el worker rechaza también una base de producción cuando no corre en modo producción, igual que la API, y espera a T1-402.
  - [T1-394](T1-394-sucesos-un-cursor-invalido-responde-siempre-400.md): aclara que STC y tráfico ya responden 400.
- **Criterios que pasaron de tarea:** T1-376 y T1-377 se dieron por hechas con un criterio pendiente cada una. Sus Notas dicen cuál es y qué tarea lo tiene ahora.
- La PR #422 no lleva fila en la revisión final: su tarea no es sensible.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** queda escrita la regla de cuándo concluye la investigación de un suceso con operador: con los dos informes, el interno firmado y el conjunto firmado y presentado. El cierre del suceso no exige esa presentación. No cambia código. Se cargan diez tareas y se ajustan cinco. En tres cambia el criterio: T1-74 dice dónde se guarda la presentación del informe conjunto; T1-380 suma el relevamiento cerrado, el inventario inicial con su acta y los bienes con la red cargada; y T1-386 hace que el worker rechace también, fuera de producción, una base de producción o una marca que no se puede leer.
- **Por qué es sensible:** la CNRT lee si una investigación obligatoria concluyó (contrato 7.6.4.1 a 7.6.4.3; técnico 8.3.6). La decisión la tomó la sesión de revisión, por delegación.
- **Qué mirar:** ¿está bien que un suceso cerrado pueda mostrar su investigación en curso hasta que se presente el informe conjunto?
- **Si está mal:** se corrige la regla en `plan/decisiones.md` y en una sola función del módulo; no hay datos guardados que cambiar.
