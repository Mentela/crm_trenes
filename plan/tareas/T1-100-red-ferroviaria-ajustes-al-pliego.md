---
id: T1-100
titulo: Red ferroviaria: calificación vigente anterior al día, tipo de los pasos a nivel de Urquiza y campos fijos completables
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-12]
requisitos: [REQ-RED-013, REQ-RED-018]
requiere_humano: false
---

## Objetivo

Corregir tres puntos donde la implementación se apartó del texto de los requisitos, para quedar del lado del pliego.

## Criterio de aceptación

- REQ-RED-018: la calificación vigente de una obra de arte a una fecha es la **última anterior a ese día**, como dice el criterio: una inspección del mismo día rige desde el día siguiente. Se corrige el test que fijaba la lectura inclusiva y se quita de las Notas de T1-12 la marca «validar con el asesor» sobre ese punto.
- REQ-RED-013: en Urquiza, la columna tipo (p. 40–53) trae «paso a nivel» o «eje de estación». «Paso a nivel» se carga sin observar la fila, con tipo y carácter «sin dato» para relevar; «eje de estación» no se carga como paso a nivel y sale en el informe como referencia. El fixture de Urquiza imita la fuente.
- REQ-RED-013: los campos fijos de un paso a nivel que quedaron «sin dato» (provincia, tipo, carácter, denominación) se pueden completar **una sola vez** con un caso de uso auditado que registra el cambio con fundamento; un valor ya cargado no se pisa. Después de completarlo, el paso deja de salir en el listado para relevar.
- Una baja retroactiva de un paso a nivel se rechaza si hay acciones legales o señales colocadas con fecha igual o posterior a la baja (test).

## Fuentes

- `plan/requisitos/RED.md` (REQ-RED-013, REQ-RED-018)
- `docs/fuentes/hallazgos/13_PBCP_LU.md` (Urquiza, anexo 1 p. 40–53)
- Revisión de las PR #101, #104 y #105

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
- Plan (T1-100, variante autónoma de delta4c-dev:feature; sin rutas HTTP ni pantallas):
  1. REQ-RED-018: `calificacionVigenteEn` toma la última calificación con fecha **anterior** al día consultado; se corrigen los tests que fijaban la lectura inclusiva.
  2. REQ-RED-013 (Urquiza): en `analizarPasosANivel`, «paso a nivel» deja tipo y carácter «sin dato» sin observar; «eje de estación» no se carga y va al informe como `eje-de-estacion`, contado en `filas.referencias`. El fixture de Urquiza imita la fuente.
  3. REQ-RED-013 (campos fijos): migración `0014-datos-fijos-completados-de-pasos.sql` y caso de uso `completarDatosFijosDePasoANivel`, auditado, con evento `red-ferroviaria.datos-fijos-de-paso-a-nivel-completados`.
  4. REQ-RED-014: `darDeBajaPasoANivel` rechaza una baja con acciones legales o señales colocadas con fecha igual o posterior.
- Hecho: todo lo del plan. `pnpm verificar` en verde (lint, tipos, límites, trazabilidad «277 requisitos, 80 hechos, 96 con test», 363 archivos y 3469 tests). REQ-RED-013 y REQ-RED-018 ya estaban en `hecho` y siguen con tests que los nombran. Decisiones:
  - Calificación: la del inventario inicial se fecha el día de la carga, así que con la regla del criterio rige desde el día siguiente (a la fecha de la carga la OdA no tiene calificación vigente). Los tests que leían la calificación inicial el mismo día de la carga ahora leen el día siguiente.
  - Completar campos fijos: la columna de `pasos_a_nivel` pasa de `null` al valor (así la leen sin cambios la condición legal, la autoridad vial, la exposición y el cierre de cruces), con una fila por PaN y campo en `datos_fijos_completados_de_pasos` (valor, texto del anexo, fundamento, actor). Un trigger nuevo (`completar_dato_fijo_de_paso`) solo deja pasar de «sin dato» a un valor con su completado registrado; lo demás de la fila sigue protegido por `pisar`. `texto` y `datos` no cambian, así reimportar el mismo archivo da el mismo informe (test). Un PaN dado de baja no se completa.
  - Efecto del fixture: los PaN de Urquiza tienen tipo «sin dato» hasta que se releven, así que no entran en la exposición de pasos vehiculares no autorizados (anexo IV 5.3.3) hasta completar el tipo. Los tests de condición legal, autoridad vial y cierre de cruces completan el tipo con el caso de uso nuevo en su preparación, en vez de leerlo del fixture. La fila «eje de estación» del km 270 se reemplazó como PaN por una fila «Calle Belgrano (cotejar)» en el mismo km.
  - El evento `red-ferroviaria.pasos-a-nivel-importados` suma `filas.referencias` (campo nuevo, versión 1 sin cambios, como en el de OdA).
- Revisión: la sesión no tenía herramienta para lanzar subagentes; la revisión de `/delta4c-dev:revision` la hizo el mismo agente con los criterios de `revisor-codigo` y `revisor-seguridad` (SQL parametrizado; candado del PaN en el completado; trigger como última defensa; ningún test aflojado: los cambios en tests existentes siguen la corrección del requisito o el fixture que imita la fuente). Conviene que la persona que integra repita la revisión con revisores en contexto limpio.
- Fuera del alcance de esta tarea (no se tocaron):
  - Las Notas de T1-12 (`plan/tareas/T1-12-red-ferroviaria-obras-de-arte-y-otros-activos.md`) siguen con la marca «validar con el asesor» sobre la lectura inclusiva, y la línea de T1-12 en `docs/arquitectura.md` dice «la última hasta ese día». La orquestación solo deja tocar el archivo de esta tarea y sumar líneas a la arquitectura, así que hay que corregirlas en otra tarea del plan.
  - No hay ruta HTTP ni pantalla para completar los campos fijos: si se quiere, va en otra tarea (T1-15 o T1-16).

