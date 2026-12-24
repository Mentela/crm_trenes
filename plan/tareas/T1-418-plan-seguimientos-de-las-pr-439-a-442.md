---
id: T1-418
titulo: Plan: seguimientos de las PR 439 a 442
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que dejó la revisión de las PR #440, #441 y #442: siete tareas nuevas, tres decisiones del dominio y lo que falta antes de la primera toma de posesión. Suma la fila de la revisión final de la #439.

## Criterio de aceptación

- Existen las tareas T1-419 a T1-425.
- `plan/decisiones.md` y la sección a del handoff tienen las tres decisiones de la sesión de revisión.
- La sección d del handoff dice qué tiene que estar antes de la primera toma de posesión.
- `plan/revision-final.md` tiene la fila de la #439.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-419](T1-419-red-ferroviaria-prioridad-alta-corregir-los-datos-de-un-paso-a-nivel-y-de-una-obra-de-arte.md): Red ferroviaria: prioridad alta: corregir los datos de un paso a nivel y de una obra de arte.
  - [T1-420](T1-420-red-ferroviaria-corregir-el-tipo-y-los-limites-de-patio-de-una-estacion.md): Red ferroviaria: corregir el tipo y los límites de patio de una estación.
  - [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md): Red ferroviaria: prioridad alta: registrar el Acta de Toma de Posesión, con confirmación de otro usuario.
  - [T1-422](T1-422-red-ferroviaria-rutas-de-la-situacion-los-responsables-el-eje-y-las-acciones-legales.md): Red ferroviaria: rutas para cambiar la situación, los responsables y el eje, y registrar acciones legales.
  - [T1-423](T1-423-bienes-prioridad-alta-salida-para-un-archivo-pendiente-cuyo-control-tambien-se-perdio.md): Bienes: prioridad alta: salida para un archivo pendiente cuyo control también se perdió.
  - [T1-424](T1-424-web-ver-responder-y-retirar-los-pedidos-de-cierre-de-fotos-perdidas.md): Web: ver, responder y retirar los pedidos de cierre de fotos perdidas.
  - [T1-425](T1-425-web-el-e2e-de-los-avisos-no-depende-de-la-carga-de-la-maquina.md): Web: el e2e de los avisos no depende de la carga de la máquina.
- **T1-380 suma un criterio:** la red de prueba le asigna un tramo del c3 a la empresa del subcontratista, y un test entra como ese usuario. Sin eso no ve nada. También dice qué corregir en el README.
- En T1-382 y T1-417 cambian solo las Notas: enlazan T1-422 y T1-424.
- **T1-422 no la pidió la sesión de revisión:** salió de leer la #442. Los casos de uso existen y ninguna ruta los llama después del Acta de TdP.
- T1-379, T1-400 y T1-404 tienen su PR abierta: sus Notas las escriben esas PR.
- La #440, la #441 y la #442 llevan su fila en la revisión final cuando se integren.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** quedan escritas tres decisiones: quién registra el Acta de Toma de Posesión en la red y quién la confirma, qué se responde a quien escribe en la red fuera de su alcance, y qué pasa si se pierde un archivo que sirve de control. No cambia código. Se cargan siete tareas; T1-419, T1-420, T1-421 y T1-423 son condición de la primera toma de posesión. T1-380 suma un criterio sobre el subcontratista de prueba. En T1-382 y T1-417 cambian solo las Notas.
- **Por qué es sensible:** el acta congela la línea de base que protege al concesionario los dos primeros años (contrato 5.4.2 y 9.6.7). Las decisiones las tomó la sesión de revisión, por delegación.
- **Qué mirar:** ¿alcanza con que dos usuarios del concesionario registren el acta en el sistema, si la firman tres partes?
- **Si está mal:** se corrige la regla en `plan/decisiones.md` y en T1-421 antes de implementarla.
