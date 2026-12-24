---
id: T1-438
titulo: Plan: seguimientos de las PR 455 a 460
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #457 y #458, lo que las PR #456 y #460 dejan para otra tarea y las filas de la revisión final de las PR #455, #457, #458 y #459.

## Criterio de aceptación

- Existen las tareas T1-439 a T1-447.
- `plan/revision-final.md` tiene las filas de la #455, la #457, la #458 y la #459.
- `plan/handoff-cierre.md` tiene los tres cuidados nuevos en la sección c, y las condiciones de la primera toma de posesión nombran T1-439, T1-440, T1-444 y T1-446.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-439](T1-439-bienes-prioridad-alta-exportar-el-acta-del-inventario-inicial-congelado.md): Bienes: prioridad alta: exportar el acta del inventario inicial congelado.
  - [T1-440](T1-440-api-prioridad-alta-conectar-el-acta-de-toma-de-posesion-de-la-red.md): API: prioridad alta: conectar el Acta de Toma de Posesión de la red.
  - [T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md): Red ferroviaria: prioridad alta: cargar las capas de vía que congela el acta.
  - [T1-446](T1-446-red-ferroviaria-prioridad-alta-corregir-una-obra-de-arte-y-la-condicion-legal-desde-el-principio.md): Red ferroviaria: prioridad alta: corregir una obra de arte y la condición legal de un paso desde el principio.
  - [T1-441](T1-441-datos-de-prueba-completar-las-pantallas-que-quedan-vacias.md): Datos de prueba: completar las pantallas que quedan vacías.
  - [T1-442](T1-442-sucesos-revisar-los-registrados-antes-de-cargar-la-red.md): Sucesos: revisar los registrados antes de cargar la red.
  - [T1-443](T1-443-red-ferroviaria-leer-las-lineas-sin-ramales-y-los-limites-de-la-concesion.md): Red ferroviaria: leer las líneas sin ramales y los límites de la concesión.
  - [T1-445](T1-445-red-ferroviaria-la-ficha-muestra-el-archivo-importado-y-las-observaciones.md): Red ferroviaria: la ficha muestra el archivo importado y las observaciones.
  - [T1-447](T1-447-red-ferroviaria-cargar-zonas-de-via-y-jurisdiccion-por-una-ruta.md): Red ferroviaria: cargar zonas de vía y jurisdicción por una ruta.
- En [T1-408](T1-408-eventos-una-base-de-pruebas-no-entrega-webhooks.md) cambian solo las Notas: el límite de los dos trabajos vivos ya no rige, lo quitó [T1-437](T1-437-eventos-con-la-suscripcion-pausada-no-sale-ningun-envio.md).
- La #456 y la #460 siguen abiertas. Sus filas de la revisión final, y las de la #440, la #441 y la #454, van cuando se integren.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** cuatro tareas nuevas son condición de la primera toma de posesión: que bienes exporte el acta con que se congeló (T1-439), que la API la conecte con la red (T1-440), que se puedan cargar la clase de vía recibida, las velocidades, la carga por eje y la superestructura (T1-444) y que se puedan corregir las obras de arte y la condición legal de un paso desde el principio (T1-446). Se escribieron tres cuidados de despliegue y operación. En T1-408 cambian solo las Notas: un límite aceptado ya no rige, porque lo quitó T1-437. No cambia código.
- **Por qué es sensible:** define qué tiene que estar antes de congelar la línea de base de cada línea (contrato 5.4.2 y 9.6.7), y el orden entre cargar la red y registrar sucesos.
- **Qué mirar:** ¿está bien que en producción no se registren sucesos de una línea hasta que su red esté cargada?
- **Si está mal:** se cambia la fila de la sección c del handoff y se le sube la prioridad a T1-442, que permite revisar los sucesos registrados antes.
