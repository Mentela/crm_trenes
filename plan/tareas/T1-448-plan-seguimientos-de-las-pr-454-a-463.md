---
id: T1-448
titulo: Plan: seguimientos de las PR 454 a 463
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #454, #456, #460, #462, #463, #464 y #465, lo que la PR #454 deja para otra tarea y las filas de la revisión final de las PR #456, #460, #461, #462 y #463.

## Criterio de aceptación

- Existen las tareas T1-449 a T1-458.
- El criterio de T1-446 pide congelar la condición legal de los pasos a nivel.
- `plan/revision-final.md` tiene las filas de esas cinco PR, y `plan/handoff-cierre.md`, sus cuidados.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-449](T1-449-red-ferroviaria-prioridad-alta-la-discrepancia-del-informe-inicial-parte-de-lo-congelado.md): Red ferroviaria: prioridad alta: la discrepancia del informe inicial parte de lo congelado.
  - [T1-453](T1-453-red-ferroviaria-prioridad-alta-exportar-el-acta-confirmada-con-su-candado.md): Red ferroviaria: prioridad alta: exportar el acta confirmada, con su candado.
  - [T1-450](T1-450-api-la-lectura-de-la-marca-de-la-base-tiene-tope-de-tiempo.md): API: la lectura de la marca de la base tiene tope de tiempo.
  - [T1-451](T1-451-sucesos-emitir-enviar-y-validar-el-parte-y-el-registro-desde-la-pantalla.md): Sucesos: emitir, enviar y validar el parte y el registro desde la pantalla.
  - [T1-452](T1-452-sucesos-anular-un-envio-a-la-cnrt-mal-registrado.md): Sucesos: anular un envío a la CNRT mal registrado.
  - [T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md): API: prioridad alta: conectar el acta de la red con el inventario inicial de bienes.
  - [T1-455](T1-455-sucesos-prioridad-alta-reservar-el-contenido-de-los-documentos-en-las-exportaciones.md): Sucesos: prioridad alta: reservar el contenido de los documentos en las exportaciones.
  - [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md): Sucesos: reservar los datos personales del plan de respuesta y de dos eventos.
  - [T1-457](T1-457-datos-de-prueba-prioridad-alta-pasar-el-acta-de-la-red-al-congelar-bienes.md): Datos de prueba: prioridad alta: pasar el acta de la red al congelar bienes.
  - [T1-458](T1-458-bienes-prioridad-alta-sin-la-lectura-del-acta-de-la-red-no-se-congela-el-inventario.md): Bienes: prioridad alta: sin la lectura del acta de la red no se congela el inventario.
- **Otras tareas que cambian:** [T1-446](T1-446-red-ferroviaria-prioridad-alta-corregir-una-obra-de-arte-y-la-condicion-legal-desde-el-principio.md), tres criterios más, una nota y una fuente; [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md), una dependencia, el puerto opcional, el orden de los candados y dos notas; [T1-440](T1-440-api-prioridad-alta-conectar-el-acta-de-toma-de-posesion-de-la-red.md), de dónde se importa la lectura de bienes y una nota.
- La PR #454 sigue abierta: su fila de la revisión final va cuando se integre.
- El test de la auditoría que pidió la sesión de revisión para T1-444 va directo en su PR, que está en curso.
- Unificar en un solo lugar la lectura de la marca toca tres paquetes: quedó en el handoff, sección e, y no como tarea.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** T1-446 pide ahora que la condición legal de cada paso a nivel se congele con el Acta de TdP; hoy no se congela. Una tarea nueva, T1-449, hace que las discrepancias del informe inicial se midan contra lo congelado, y es condición para abrir su ruta. Otra, T1-453, permite que bienes compruebe que se congela con la misma acta que la red: T1-432 pasa a depender de ella, T1-454 y T1-457 la conectan en la API y en los datos de prueba, y T1-458 frena la congelación si falta. En T1-440 cambia solo de dónde se importa la lectura de bienes. Otras tres son del arranque de la API (T1-450), de las pantallas del parte y del registro a la CNRT (T1-451) y de anular un envío mal registrado (T1-452). T1-455 y T1-456 reservan datos personales que hoy salen en las exportaciones: la primera, antes de entregar un expediente real. No cambia código.
- **Por qué es sensible:** define qué entra en la línea de base de los dos primeros años (contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7) y si queda constancia de qué pasos a nivel no autorizados había ese día (anexo IV 5.3.3).
- **Qué mirar:** ¿está de acuerdo el asesor en que la multa por pasos no autorizados se rige por la cláusula 9.6.7 los dos primeros años, y por eso conviene congelar su condición legal?
- **Si está mal:** congelar la condición legal no saca a ningún paso del listado de exposición a la multa: solo sobraría un dato en el inventario.
