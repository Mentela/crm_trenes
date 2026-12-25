---
id: T1-483
titulo: Plan: seguimientos de las PR 480 a 490
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #488, #489, #490 y #491, sus decisiones, y las filas de la revisión final de las PR #480, #483, #484, #485, #488, #489 y #490.

## Criterio de aceptación

- Existen las tareas T1-482, T1-484, T1-485, T1-486, T1-487 y T1-488, y están ampliadas T1-456, T1-469, T1-480 y T1-481.
- `plan/revision-final.md` tiene las filas de esas siete PR.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen las tres decisiones. En el handoff, lo cumplido figura como cumplido y se suma lo que falta.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-482](T1-482-red-ferroviaria-prioridad-alta-corregir-los-datos-y-el-km-de-una-obra-de-arte.md): Red ferroviaria: prioridad alta: corregir los datos y el km de una obra de arte.
  - [T1-484](T1-484-red-ferroviaria-ver-los-pasos-que-una-correccion-saco-del-listado-de-exposicion.md): Red ferroviaria: ver los pasos que una corrección sacó del listado de exposición.
  - [T1-485](T1-485-sucesos-prioridad-alta-corregir-el-conductor-o-el-jefe-de-tren-conserva-lo-que-decia.md): Sucesos: prioridad alta: corregir el conductor o el jefe de tren conserva lo que decía.
  - [T1-486](T1-486-sucesos-registrar-una-medida-de-investigacion-y-cerrar-el-suceso-a-la-vez-no-se-traban.md): Sucesos: registrar una medida de investigación y cerrar el suceso a la vez no se traban.
  - [T1-487](T1-487-sucesos-la-pantalla-avisa-que-lleva-el-expediente-y-donde-queda-el-motivo.md): Sucesos: la pantalla avisa qué lleva el expediente y dónde queda el motivo.
  - [T1-488](T1-488-base-una-regla-de-la-exportacion-no-deja-ver-el-valor-si-es-asincronica-ni-toca-la-clave.md): Base: una regla de la exportación no deja ver el valor si es asincrónica ni toca la clave.
- **Tareas que cambian:** [T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md) pone al día su objetivo. [T1-480](T1-480-worker-prioridad-alta-la-exportacion-final-reserva-lo-que-cada-evento-declara-reservado.md) suma que su regla no puede fallar. [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md) suma dos asserts que se habían perdido, el ajuste de otro test y las descripciones de la API. [T1-481](T1-481-api-prioridad-alta-los-tests-del-acta-congelan-bienes-con-dos-personas.md) suma que `montar` limpie si falla. En dos que ya están hechas se corrige la nota: [T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md) precisa en sus notas cuándo podría congelar otra empresa (su sección para la revisión final no se toca: el texto corregido está en la fila de `plan/revision-final.md`), y [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md) dice qué asserts perdió. Ninguna cambia de módulo ni deja de pedir revisión.
- Las filas de las PR #486 y #487 van en el próximo plan.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** se cargan seis tareas. T1-482 permite corregir los datos y el km de una obra de arte, y tiene que estar antes de la primera toma de posesión. T1-484 lista los pasos a nivel no autorizados que una corrección sacó del listado de exposición a la multa. T1-485 conserva el nombre y el legajo anteriores cuando se corrige el conductor o el jefe de tren de un suceso, que hoy se pierden; tiene que estar antes de cargar datos reales. T1-486 evita que dos pedidos a la vez se traben. T1-487 avisa en la pantalla qué lleva el expediente. T1-488 cierra dos casos raros de la exportación en los que se podría ver un valor reservado. T1-456, T1-480 y T1-481 suman controles, T1-469 pone al día su objetivo, y se corrigen las notas de T1-454 y T1-473. Se asientan tres decisiones de la sesión de revisión y se da por cumplido que la auditoría no lleve el contenido de los documentos de sucesos. No cambia código.
- **Por qué es sensible:** define qué datos personales se conservan (Ley 25.326), qué recibe una autoridad y qué falta antes de la primera toma de posesión, que no tiene vuelta atrás (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ¿está de acuerdo con las tres decisiones del 2026-12-25? Que un acta de la red ya confirmada con un error de tipeo no se corrija y bienes se congele con esa misma referencia. Que una sola persona pueda corregir como mal cargado un paso no autorizado, si después se ve en una lista aparte. Y que la autoridad reciba también lo que decía cada texto antes de corregirlo (salvo el conductor y el jefe de tren, hasta T1-485), pero no la lista de quién accedió.
- **Si está mal:** se corrige el criterio de la tarea antes de tomarla, o se pide una que cambie lo decidido. Un acta ya congelada no se cambia, y un expediente ya entregado no se puede retirar.
