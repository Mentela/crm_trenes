---
id: T1-551
titulo: Sucesos: declarar qué eventos puede recibir un sistema externo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-495, T1-550, T1-573]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-495](T1-495-sucesos-prioridad-alta-la-cnrt-ve-solo-los-documentos-con-un-envio-registrado.md) la CNRT ve un documento recién cuando se registra su envío. El evento de la emisión todavía le avisaría antes a un sistema externo suscripto, con el período, el corte y la cantidad de sucesos. **Tiene que estar antes de dar de alta la primera suscripción externa, de quien sea.**

## Criterio de aceptación

- `sucesos.documento-enviado-a-la-cnrt`, que se publica al registrar el envío, se declara externo ([T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md)), con su motivo.
- Se revisan los demás eventos del módulo. Se declaran externos solo los que tienen un destinatario concreto; en duda, no. `modulos/sucesos/SPEC.md` lista los externos y por qué.
- Un test lleva la lista cerrada de los externos del módulo: sumar uno es una decisión que se ve en la PR.
- Test con una suscripción externa con `*`: al emitir un documento no recibe nada y al registrar el envío, sí. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 8.4.1; Ley 25.326, art. 4; REQ-SUC-014.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #564, 2026-12-28, por delegación. «Interpretación: validar con el asesor».
