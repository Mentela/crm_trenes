---
id: T1-465
titulo: Sucesos: afinar el filtro de personas en los textos que se mandan a la CNRT
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-72]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

[T1-72](T1-72-sucesos-parte-y-registro-envio.md) reserva las causas y las medidas que nombran a una persona cargada en el suceso (`src/dominio/personasEnTextos.ts`). Quedan casos raros: en uno pasa un teléfono; en los demás se tapa de más y la CNRT recibe menos de lo que corresponde. **Tiene que estar antes del primer envío real a la CNRT.** La lectura de causas y medidas antes de enviar sigue siendo obligatoria.

## Criterio de aceptación

- Con tres teléfonos en el campo («341-555-0101 555 0202 555 0303»), «Se llamó al 555-0101» se reserva, y también con los otros dos.
- «Conductor del tren 3045» en el nombre no tapa «Demora del tren 3045»: un número que sigue a tren, km o locomotora no es un código personal.
- «Legajo 1234» o «Pérez DNI 30123456» en el nombre no tapan un texto que solo dice «legajo» o «DNI»: legajo, leg, dni y cuil no identifican. El número sí, y los tests que hoy los nombran lo comprueban por el número.
- En «legajo del maquinista; 45 días», un punto, una coma o un punto y coma después del cargo corta: 45 no se toma como legajo.
- «Mitre 742 entre 3 y 4», «Mitre 742, piso N° 3» y «Mitre 742 2 B» no tapan «Reponer 3 durmientes en la estación Mitre», ni con 4 ni con 2. El domicilio completo se sigue reservando.
- Ningún caso que hoy se reserva por nombrar a una persona deja de reservarse. Los tests existentes no se aflojan.
- Tests vistos en rojo por cada caso. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 8.4.1; REQ-SUC-014.

## Notas

- **Sensible:** datos personales que salen de la empresa. Prioridad media.
- Pedida por la sesión de revisión en la PR #454, 2026-12-25.
