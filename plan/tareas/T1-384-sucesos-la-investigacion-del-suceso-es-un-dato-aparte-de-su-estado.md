---
id: T1-384
titulo: Sucesos: la investigación del suceso es un dato aparte de su estado
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-74, T1-153]
requisitos: [REQ-SUC-009, REQ-SUC-012]
requiere_humano: true
---

## Objetivo

El catálogo tiene el estado `en_investigacion`, pero ninguna ruta lo asigna. Quien mira el listado no sabe si la investigación se abrió, sigue en curso o concluyó. La operación (registrado, informado, normalizado, cerrado) y la investigación avanzan cada una por su lado: la investigación se inicia de inmediato, antes de normalizar (contrato 7.6.4.1). Por eso no puede ser un estado más. Decidido por la sesión de revisión, 2026-12-23 ([plan/decisiones.md](../decisiones.md)).

## Criterio de aceptación

- Cada suceso muestra `investigacion`: `sin_abrir`, `en_curso` o `concluida`. Es un dato aparte del `estado` y no lo cambia.
- Lo deduce una función pura de `src/dominio/` a partir de lo que ya está guardado. No se guarda una columna nueva que pueda contradecir a los informes.
- **En curso** desde que se abre el informe de investigación interna, esté o no normalizado el suceso. Un test con cada caso.
- **Concluida**, un test por cada caso, también el inmediatamente anterior a concluir:
  - con operador: cuando el informe conjunto está firmado por las dos partes **y** presentado a la AC (REQ-SUC-012; PETG 8.3.6). Con el informe interno firmado y el conjunto pendiente, sigue en curso;
  - sin operador: cuando se firma el informe interno (REQ-SUC-009; contrato 7.6.4.3; PETG 8.3.4).
- `en_investigacion` deja de ofrecerse como estado en la web, los filtros y OpenAPI. Se conserva en `src/contratos.ts` y en la restricción de la base, para no romper a quien ya lo lee. Un test comprueba que ninguna ruta lo asigna.
- No cambia ningún plazo, reloj ni requisito de cierre.
- El listado, el detalle y el filtro muestran el dato con texto, no solo con color. El listado lo trae sin una consulta por suceso.
- Un usuario de otra empresa no se entera por este dato de una investigación que no puede ver.
- OpenAPI y `SPEC.md` al día. `pnpm verificar` y el e2e de sucesos en verde.

## Fuentes

- Contrato 7.6.4.1 a 7.6.4.3; PETG 8.3.1 a 8.3.6.
- REQ-SUC-009 y REQ-SUC-012 ([plan/requisitos/SUC.md](../requisitos/SUC.md)).
- El pliego no nombra los estados del suceso ni los de la investigación: los nombres son del sistema.

## Notas

- **Sensible:** la CNRT lee este dato, y dice si una investigación obligatoria concluyó.
- Reemplaza la versión anterior de esta tarea, que hacía pasar el suceso al estado `en_investigacion`.
- Depende de [T1-153](T1-153-sucesos-tablero-sin-datos-de-otro-alcance-y-recurrencia-en-lote.md) solo por orden: tocan el mismo módulo. De T1-74 usa el informe conjunto.
- Al terminar, [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md) suma a los datos de prueba un suceso en cada situación.

### Lo hecho

- Plan: la regla en una función pura, los hechos leídos en la consulta que trae el suceso, el mismo dato en el filtro, y después OpenAPI, web y `SPEC.md`.
- `investigacionDelSuceso` (`src/dominio/situacionDeInvestigacion.ts`) decide con seis hechos: informe abierto, informe firmado, si hay expediente, si hubo operador, informe conjunto firmado por las dos partes e informe conjunto presentado. `src/aplicacion/situacionDeInvestigacion.ts` los lee como bits en la misma consulta, y el filtro usa esa misma función. No hay columna ni migración nueva.
- Llevan `investigacion` el alta, la edición, el informe, la búsqueda del alta propia, el detalle, `GET /sucesos` y el tablero. `GET /sucesos` y `GET /sucesos/tablero` filtran por ella. No va en la auditoría ni en los eventos.
- `en_investigacion` salió de los estados de OpenAPI, del filtro (400) y de la web. Sigue en `src/contratos.ts`, en el tipo de la base, en la restricción de la base y en la regla de cierre, que no cambió.
- Pantallas: insignia con texto en el tablero y en el detalle, y filtro «Investigación» en el tablero. Con el filtro puesto, el encabezado aclara que la cuenta es la del filtro.

### Lo que decidí donde el criterio no lo dice

- Sin expediente todavía no consta si hubo un operador: con el informe interno firmado sigue en curso.
- Si hubo operador lo dice solo el expediente, igual que en el cierre. Un suceso vinculado a un convenio de pasajeros con el expediente «sin operador» puede concluir y cerrarse sin informe conjunto: que el vínculo cuente en las dos reglas va en una tarea aparte, en la próxima PR de plan.
- Con operador hacen falta los dos: el informe interno firmado (contrato 7.6.4.2 y 7.6.4.3; técnico 8.3.3 y 8.3.4) y el conjunto firmado y presentado, que el técnico 8.3.6 suma. Lo decidió la sesión de revisión en la PR #425, 2026-12-24; la fila de `plan/decisiones.md` va en la próxima PR de plan.
- El cierre exige el informe conjunto firmado, no que se haya presentado a la CNRT: un suceso con operador puede quedar cerrado con la investigación en curso hasta que se registre la presentación.
- Un informe conjunto firmado y presentado al que le falten causas, responsables o medidas no concluye (técnico 8.3.6): la firma no exige que esté completo, y el cierre del suceso ya lo trataba como incompleto.
- Corregir el informe conjunto deja una versión sin firmar: la investigación vuelve a estar en curso. Una presentación anterior a la última firma no cuenta.

### Lo que falta

- **T1-74 no está hecha** (figura en `depende`, con estado `lista`). Ninguna ruta registra todavía la presentación del informe conjunto a la CNRT, así que **hoy un suceso con operador no llega a `concluida` desde el sistema**: queda en curso. Los tests cargan esa comunicación directo en la base. T1-74 tiene que guardarla en `comunicaciones_del_suceso` con tipo `informe_conjunto`, destino `cnrt` y `enviada_en` igual o posterior a la última firma. El índice único `una_comunicacion_por_destino` no deja presentar una versión corregida: si el informe conjunto se corrige después de presentado, la investigación queda en curso sin salida hasta que se resuelva. Va como tarea en la próxima PR de plan, junto con T1-74. REQ-SUC-012 sigue `en-curso` por lo mismo.
- La API falsa del e2e (`apps/web/e2e/api-sucesos-falsa.ts`) no devuelve `investigacion`, y `apps/web` queda fuera de esta tarea: en esos recorridos se lee «Investigación sin datos». Hace falta una tarea de `apps/web` que la agregue y filtre el tablero en el recorrido.
- El recorrido con el dato lo probé con un test de Playwright temporal que no quedó en el repositorio: tablero, filtro, filtro sin resultados y detalle, a 375 y 1280 px, sin violaciones de axe y sin scroll horizontal.
- La revisión de código, seguridad y pantallas la hice yo con los criterios de los revisores del plugin: en esta sesión no había forma de lanzar revisores aparte. Encontró que el encabezado filtrado daba la cuenta como si fuera la de todo el alcance; quedó corregido con su test. Una revisión independiente posterior encontró el informe conjunto incompleto que concluía, corregido con su test, y que los dos selectores dejaban al título sin ancho entre 960 y 1100 px: pasaron a su propio renglón, debajo del encabezado.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** Cada suceso muestra, aparte de su estado, si la investigación está sin abrir, en curso o concluida, y se puede filtrar por eso. Se deduce de los informes, las firmas y las comunicaciones guardadas. El estado «en investigación», que ninguna ruta asignaba, dejó de ofrecerse.
  En `modulos/sucesos/src/web/TableroDeSucesos.test.tsx`, el test del recorrido con teclado exigía que el primer Tab llegara al escenario de peaje; ahora exige que llegue al filtro de investigación y el segundo al escenario.
- **Por qué es sensible:** La CNRT lee este dato, que dice si concluyó una investigación obligatoria (contrato 7.6.4.1 a 7.6.4.3; técnico 8.3.6). Mientras no esté hecha T1-74, ningún suceso con operador puede figurar como concluido, aunque el informe conjunto se haya presentado por fuera del sistema. Es un límite aceptado: el sistema todavía no registra esa presentación, y T1-74 va por delante.
- **Qué mirar:** ¿Está bien que un suceso sin expediente siga «en curso» con el informe interno firmado, y que uno con operador pida los dos informes, el interno firmado y el conjunto presentado a la CNRT?
- **Si está mal:** La CNRT vería como abierta una investigación terminada, o como concluida una que no lo está. No cambia ningún plazo ni el cierre, y se corrige en una sola función sin tocar datos guardados.
