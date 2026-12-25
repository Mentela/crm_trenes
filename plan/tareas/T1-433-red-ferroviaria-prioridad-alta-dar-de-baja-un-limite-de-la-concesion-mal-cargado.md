---
id: T1-433
titulo: Red ferroviaria: prioridad alta: dar de baja un límite de la concesión mal cargado
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-007, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Un límite de la concesión se carga por la aplicación ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)), pero si está mal no hay cómo sacarlo. Decide qué tramos, estaciones y obras quedan marcados fuera de la concesión. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- Antes del Acta de TdP de la línea, el rol `concesionario` con alcance sobre el ramal da de baja un límite, con motivo obligatorio (422 si falta). Los demás roles solo leen (403).
- No se borra: quedan la versión, la auditoría y el evento. No hay ruta `DELETE`.
- Lo que se cargó con ese límite no puede quedar contradiciéndolo: las marcas de «fuera de la concesión» de tramos, estaciones y obras se recalculan en la misma transacción, o responde 409 y dice qué hay que corregir antes.
- Después del acta responde 409: es un cambio de extensión, con acto y confirmación de otro usuario ([T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md)).
- El inventario congelado no cambia, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 5.4.2 y 6.2.1; REQ-RED-007 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** mueve qué queda dentro de la concesión.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24.
- **Qué se hizo:** `POST /red/carga-inicial/bajas-de-limites` da de baja un límite, nombrado por ramal, km y desde cuándo rige (ninguna ruta lista los límites; la va a dar [T1-443](T1-443-red-ferroviaria-leer-las-lineas-sin-ramales-y-los-limites-de-la-concesion.md)). La migración 0026 agrega `limites.baja_cambio_id` y la tabla `incorporaciones_del_listado`, y no toca ninguna fila cargada. El límite deja de contar a toda fecha, también anterior: nunca valió.
- **Plan seguido:** los controles, los candados (acta e importación, en ese orden) y el cierre con el acta de la carga inicial (T1-379); la marca con el cambio que la respalda, de T1-444.
- **Recalcular y no solo responder 409:** ninguna ruta puede cambiar una marca ya cargada, así que un 409 a secas no tendría salida. El alcance de una estación ya se calculaba al leer; el de una obra de arte se guardaba, y ahora también se calcula al leer. Una fila del listado fuera de la concesión no tiene tramo: se le da de alta con la regla de la importación. Eso no se deshace desde la aplicación, así que responde 409 con la lista hasta que se pide con `incorporarTramos`, o se manda el límite correcto en `enSuLugar`.
- **Quiénes leen límites:**
  - Dejan de contar el dado de baja, cada uno con un test que falla si vuelve a contarlo: `limitesALaFecha` (alcance de estaciones y obras a una fecha, y la importación de obras), `limitesDelRamal` (cruces y todas las correcciones de km y de progresivas), `limitesVigentes` (importación del listado de ramales), la huella del acta pendiente y el trigger de la base que rechaza un tramo que cruza un límite.
  - Salen bien sin tocarlos, porque leen lo anterior: los elementos que se congelan y la comparación con el inventario de inicio, y las obras cercanas (el puerto para otros módulos).
  - Un paso a nivel no lleva marca de fuera de la concesión.
  - La exportación lleva la tabla entera, con el dado de baja, su cambio y las filas que entraron. Ningún otro módulo lee la tabla.
- **Importar otra vez la misma planilla:** ninguna importación carga límites, así que no lo trae de vuelta. El alta a mano en ese punto responde 409 `limite-dado-de-baja` hasta que se manda `volverACargar`, y queda auditada en el límite dado de baja. Las filas ya incorporadas no se duplican.
- **Acta pendiente:** la baja de un límite que rige el día del acta frena la confirmación (409 `red-cambiada`) aunque el inventario quede igual. La de uno que no rige ese día, no (esto último, sin un test propio).
- **Asserts que cambian en tests existentes:** en `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben no tenía `post /red/carga-inicial/bajas-de-limites` y ahora la exige. Ningún otro. En `src/http/actaDeTdP.test.ts` se suma una prueba.
- **Límites:**
  - No hay ruta para sacar un tramo mal incorporado a la concesión. Por eso no se puede reemplazar un límite por otro que deje más allá tramos ya cargados como de la concesión (409 `tramos-mas-alla-del-limite`), y un límite cargado después del listado no los saca. Hace falta otra tarea, con prioridad alta y antes de la primera toma de posesión.
  - Las filas que la importación rechazó por cruzar el límite entran al importar otra vez el archivo; las del anexo III que no encontraron tramo, igual (esto último, sin un test propio).
  - El informe de una importación anterior sigue diciendo lo que se vio ese día.
  - El evento nuevo `red-ferroviaria.limite-dado-de-baja` todavía no lo consume nadie.
  - Desde ahora un límite cargado después de las obras de arte también las marca al leer, como ya pasaba con las estaciones.
- **De la revisión de la PR #506:** `SPEC.md` dice, en los límites conocidos, que una obra distinta en el km del que se corrigió otra del mismo tipo sale como duplicado y no entra; con un paso a nivel pasa si coincide la denominación.
- **Revisión:** no hubo revisión independiente. Esta sesión no tenía cómo lanzar subagentes: el diff lo repasó quien lo escribió, con la guía del revisor de código.
- **Verificación:** los tests se escribieron junto con el código y no antes. Para verlos en rojo se rompieron a propósito diez partes, de a una (cada lectura de límites, el trigger, la huella, la auditoría, los avisos), y falló algún test en cada caso; la del reimportar obras cargadas antes de esta tarea no fallaba y se le agregó el caso. Se corrieron `modulos/red-ferroviaria` y los tests de `apps/` que leen la red (128 archivos, 1323 tests en verde); después se sumó el test de volver a cargar un límite bien puesto y se corrió de nuevo su archivo. La corrida completa con cobertura queda para el CI.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Antes del Acta de TdP, el concesionario puede dar de baja un límite de la concesión mal cargado, siempre con motivo. El límite no se borra, pero deja de contar para todas las fechas. Las estaciones y las obras de arte que dejaba afuera pasan a ser de la concesión, y los tramos también, si se pide a propósito después de ver la lista. En la misma operación se puede cargar el límite correcto. Con un acta pendiente, dar de baja un límite que rige ese día impide confirmarla. En `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben no incluía la baja de límites y ahora la exige.
- **Por qué es sensible:** Mueve qué tramos y obras son de la concesión y entran en el inventario que congela el Acta de TdP, la línea de base del contrato 9.6.7. Cambia también lo que se lee para fechas pasadas.
- **Qué mirar:** ¿Está bien que, antes del acta, el concesionario pueda dar de baja un límite solo con un motivo y sin que lo apruebe otra persona, y que con eso entren tramos y obras a la concesión?
- **Si está mal:** Se pueden congelar en el inventario del acta tramos y obras que no son de la concesión, o faltar los que sí son. Antes del acta el límite se puede volver a cargar, y las estaciones y las obras vuelven a quedar afuera; los tramos que entraron, no: hoy no hay ruta para sacarlos. Después del acta la baja responde 409 y lo congelado no cambia. Quedan guardados el límite, quién lo dio de baja y por qué.
