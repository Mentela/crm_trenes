---
id: T1-492
titulo: Red ferroviaria: prioridad alta: un paso a nivel corregido no queda repetido ningún día
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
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
