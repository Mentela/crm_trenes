---
id: T1-492
titulo: Red ferroviaria: prioridad alta: un paso a nivel corregido no queda repetido ningún día
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-482]
requisitos: [REQ-RED-004]
requiere_humano: true
---

## Objetivo

Al corregir el km o la denominación de un paso a nivel ([T1-419](T1-419-red-ferroviaria-prioridad-alta-corregir-los-datos-de-un-paso-a-nivel-y-de-una-obra-de-arte.md)) se responde 409 si queda igual a otro del ramal, pero solo se mira el primer día de la corrección y hoy (`src/aplicacion/correccionesDePaso.ts`, `rechazarSiQuedaRepetido`). Si los dos coinciden solo en días del medio, la corrección entra. Si el acta cae en uno de esos días, se congelan dos pasos iguales y no se deshace. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Se miran todos los días de la vigencia corregida en que cambia el km o la denominación de algún paso del ramal, también el propio. Es la misma regla que tienen las obras de arte desde [T1-482](T1-482-red-ferroviaria-prioridad-alta-corregir-los-datos-y-el-km-de-una-obra-de-arte.md), sin copiarla si se puede compartir.
- Si coincide en cualquiera de esos días responde 409, dice con cuál paso y desde qué día, y no guarda nada.
- Un test por ruta para cada caso: repetido el primer día, solo en días del medio por un cambio del otro paso, solo en días del medio por un cambio del propio, y hoy. Otro comprueba que dos pasos que estuvieron en el mismo km en días distintos se aceptan.
- Completar la denominación «sin dato» (`/red/correcciones/datos-sin-dato-de-pasos-a-nivel`, `completarDatosFijosDePasoANivel` en `datosFijosDePaso.ts`) aplica la misma regla: 409 si queda igual a otro algún día, sin guardar nada, con test. Hoy no lo mira.
- Esa ruta toma también el candado de importación de la línea, como la corrección. Hoy toma solo el del paso, y dos pasos completados a la vez no se verían. Con un test que fuerce el orden con dos conexiones.
- Los asserts existentes no se aflojan. Tests atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-RED-004.

## Notas

- **Sensible, prioridad alta:** lo congelado con el acta no se edita.
- Pedida por la sesión de revisión en la PR #506, 2026-12-25; la ruta de los datos «sin dato» se sumó en la revisión de la PR #511.
- **Qué se hizo:** corregir el km o la denominación de un paso a nivel, y completar la denominación «sin dato», miran todos los días en que vale lo que se escribe, no solo el primero y hoy. Si algún día queda con el ramal, el km y la denominación de otro paso, responden 409, dicen con cuál y desde qué día, y no guardan nada.
- **Plan seguido:** la regla de T1-482 pasó a una función compartida (`src/aplicacion/repetidos.ts`), que usan los pasos y las obras de arte. En `correccionesDeObra.ts` cambió solo de lugar: mismos días, mismo mensaje y sus tests sin tocar. Los días son el inicio de cada paso del ramal y el de cada corrección de su km o de su denominación. No hay migración, ruta ni evento nuevos.
- **Hoy ya no se mira aparte:** entra solo cuando está entre los días que se corrigen. Antes, corregir un período viejo respondía 409 si hoy había dos iguales, aunque la corrección no tocara el día de hoy.
- **Candado:** la ruta de los datos «sin dato» toma el de importación de la línea antes que el del paso, en el mismo orden que la corrección. Por la ruta, dos pedidos de la misma línea ya se ordenaban con el candado del Acta de TdP (T1-421), que toma toda corrección. El de importación queda como segunda barrera y ordena contra lo que lo tome sin el del acta. El test tiene ese candado desde otra conexión, comprueba que uno de los dos completados lo espera, y que al soltarlo entra uno solo.
- **Asserts que cambian en tests existentes:** ninguno. El mensaje del 409 de los pasos decía «El 2026-03-01 el paso…» y ahora «Desde el 2026-03-01 el paso…»; ningún test existente lo miraba.
- **Límites:** no busca pares repetidos que ya estuvieran guardados antes de este cambio. Al importar, un paso o una obra real puede salir como `duplicado`, y no cargarse, si otro del mismo nombre o tipo se corrigió desde ese km: quedó en `SPEC.md`, pendiente de la PR #506. Dos pasos con la denominación «sin dato» y el mismo texto del anexo cuentan como iguales, como antes.
- **Verificación:** `src/http/pasosRepetidos.test.ts`, por ruta y con `crm_app`, se vio en rojo antes del código: 8 de 10. Seis fallaban por el defecto. «Repetido desde el primer día» y «repetido recién desde hoy» fallaban solo por el texto nuevo del mensaje: eso ya se rechazaba. Los otros dos comprueban lo que se tiene que seguir aceptando. En verde, por separado: lint, tipos, límites, trazabilidad y `modulos/red-ferroviaria` completo, ya con la PR #513 integrada (114 archivos, 1065 tests). La corrida completa con cobertura queda para el CI.
- **Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre 0c9f601: sin hallazgos. La sesión de revisión de la PR #519, con dos revisores y un refutador sobre 569fe48, no encontró problemas en el código y pidió tests:
  - los casos de «días del medio» compartían el 1 de abril y se tapaban entre sí: ahora cada uno tiene su día;
  - faltaba corregir solo la denominación, y corregir un período viejo cuando hoy ya hay dos iguales. El segundo caso guarda el repetido por SQL, porque por las rutas no se puede.

  Los dos tests nuevos pasan con el código como estaba. Se comprobó que muerden: sacando de a una las tres condiciones que señaló la revisión, y volviendo a mirar el día de hoy, falla el test de cada caso. El código no cambió.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Al corregir el km o el nombre de un paso a nivel, o completar un nombre que faltaba, el sistema mira todos los días en que vale lo nuevo. Si algún día el paso queda en el mismo ramal y km y con el mismo nombre que otro, lo rechaza, dice con cuál y desde qué día, y no guarda nada. Antes la corrección miraba solo el primer día y hoy, y completar el nombre no lo miraba.
- **Por qué es sensible:** El Acta de Toma de Posesión congela los pasos a nivel que rigen ese día, y lo congelado no se edita. Dos pasos iguales ese día quedarían los dos en el inventario inicial (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ¿Está bien que el sistema rechace siempre dos pasos a nivel con el mismo ramal, km y nombre el mismo día, sin una forma de dejarlos pasar con un motivo?
- **Si está mal:** Si la regla dejara pasar un caso, un acta con fecha en uno de esos días congelaría dos pasos iguales. La red se puede corregir después; la copia congelada, no. Si rechazara de más, la corrección o el nombre no se guardan y el paso sigue como estaba hasta que se corrija el otro o se use otro nombre; si mientras tanto se confirma el acta, se congela con el dato viejo o «sin dato».
