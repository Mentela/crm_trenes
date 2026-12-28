---
id: T1-559
titulo: Sucesos: prioridad alta: el mismo texto reservado no sale en claro sin que nadie lo decida
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-494]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Con [T1-494](T1-494-sucesos-prioridad-alta-reservar-a-mano-una-causa-o-una-medida-al-emitir.md) se reserva a mano una causa o una medida, pero cada marca vale para ese texto en ese lugar. Si otra medida u otra causa dice lo mismo, sale en claro y la CNRT lee el nombre, aunque la respuesta diga que el campo tiene algo reservado a mano. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- **Texto repetido.** Si en el documento va a salir en claro un texto idéntico a uno reservado a mano, sea causa o medida y de cualquier suceso, la emisión responde 409 antes de emitir. El error dice el suceso y el id de cada copia, sin el texto.
- Se resuelve marcando también la copia, o dejándola con `enClaro` y motivo. Hoy `enClaro` responde 422 si ese texto no estaba reservado en ese lugar: en este caso se admite.
- Vale también para un corte posterior con una medida o una causa nueva que repite el texto, y al registrar el envío de un documento que ya lo lleva.
- El sistema no tapa la copia por su cuenta.
- **Otra empresa.** `reservasAnteriores` mira solo las reservas de la empresa que emite, y las rutas de lectura respetan las de cualquiera. La emisión y el envío usan la misma regla que la lectura. Test con un usuario de otra empresa.
- **Fundamento de la validación del envío.** Lo lee la CNRT: se rechaza si contiene entero un texto reservado a mano (`exigirFundamentoSinReservados`), sin repetirlo en el error.
- Tests por ruta, atendidos con `crm_app`, antes del código. En `reservasAMano.test.ts` hay asserts que fijan que la copia sale en claro: si alguno tiene que cambiar, es a más estricto, y la nota dice qué exigía y qué exige. `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #567, 2026-12-28.
