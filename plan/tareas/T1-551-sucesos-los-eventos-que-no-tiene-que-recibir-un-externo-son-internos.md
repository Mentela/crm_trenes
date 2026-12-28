---
id: T1-551
titulo: Sucesos: los eventos que no tiene que recibir un externo son internos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-495, T1-550]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-495](T1-495-sucesos-prioridad-alta-la-cnrt-ve-solo-los-documentos-con-un-envio-registrado.md) la CNRT ve un documento recién cuando se registra su envío. El evento de la emisión todavía le avisaría antes a un sistema externo suscripto, con el período, el corte y la cantidad de sucesos. **Tiene que estar antes de dar de alta la primera suscripción externa, de quien sea.**

## Criterio de aceptación

- `sucesos.documento-para-la-cnrt-emitido` se publica como interno ([T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md)).
- Se revisan todos los eventos del módulo. `modulos/sucesos/SPEC.md` dice de cada uno si es interno y por qué.
- `sucesos.documento-enviado-a-la-cnrt`, que se publica al registrar el envío, sigue saliendo: así un externo se entera cuando corresponde.
- Un test recorre los eventos del módulo y falla si uno nuevo no está clasificado.
- Test con una suscripción externa con `*`: al emitir no recibe nada y al registrar el envío, sí. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 8.4.1; Ley 25.326, art. 4; REQ-SUC-014.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #564, 2026-12-28, por delegación. «Interpretación: validar con el asesor».
