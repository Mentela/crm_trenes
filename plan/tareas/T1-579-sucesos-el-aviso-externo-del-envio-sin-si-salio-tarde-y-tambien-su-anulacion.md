---
id: T1-579
titulo: Sucesos: el aviso externo del envío a la CNRT no dice si salió tarde, y también sale su anulación
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-551]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-551](T1-551-sucesos-los-eventos-que-no-tiene-que-recibir-un-externo-son-internos.md) un solo evento de sucesos puede salir a un sistema externo: el del envío de un documento a la CNRT. Dice si salió tarde o si su hora está a validar, que es una evaluación nuestra. Y si el envío se anula, el otro sistema no se entera y se queda con un dato falso. **Tiene que estar antes de dar de alta la primera suscripción externa.**

## Criterio de aceptación

- `sucesos.documento-enviado-a-la-cnrt` pasa a la versión 2, sin `remision`. La 1 deja de ser externa. Los ids, la huella, el canal y las horas siguen.
- `sucesos.envio-a-la-cnrt-anulado` se declara externo en una versión nueva, con los ids, el documento, el período y la hora de la anulación. No lleva `remision` ni la causa.
- La validación de un envío sigue interna.
- La nota dice quién consume hoy cada uno de los dos eventos en `apps/` y `modulos/`. Si alguien necesita lo que se saca, se frena y se avisa.
- La lista cerrada, la tabla de `SPEC.md` y el test por ruta quedan al día: con una suscripción a `*` llegan el envío y la anulación, y la validación no.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; Ley 25.326, art. 4; REQ-SUC-014. El pliego pide remitir el registro cada semestre; no se encontró que pida un aviso automático ni qué tiene que llevar. «Interpretación: validar con el asesor».

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #590, 2026-12-29, por delegación.
- Ningún externo que no sea la CNRT se da de alta antes de [T2-86](T2-86-eventos-suscripciones-por-empresa.md): la suscripción no distingue empresa ni línea.
