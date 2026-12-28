---
id: T1-553
titulo: Sucesos: prioridad alta: un documento que nunca se mandó no lo ve un externo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-494, T1-495]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-495](T1-495-sucesos-prioridad-alta-la-cnrt-ve-solo-los-documentos-con-un-envio-registrado.md) la CNRT ve un documento cuando tiene un envío registrado, también si después se anuló. Si el envío se cargó por error, el documento nunca se mandó y la CNRT lo lee igual, aunque después se haya reservado a mano un texto que lleva en claro ([T1-494](T1-494-sucesos-prioridad-alta-reservar-a-mano-una-causa-o-una-medida-al-emitir.md)). **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- Un externo no ve un documento si todos sus envíos están anulados por `cargado_por_error` o `documento_equivocado`: el mismo 404 y la misma auditoría que un id que no existe.
- Lo sigue viendo si tiene un envío sin anular, o uno anulado por `rebotado` u `otra`.
- Vale en el listado, el detalle, el PDF, la verificación, las tres tablas de envíos de la exportación del módulo, `informes_registrados` y el conteo de la revisión de ubicaciones. La condición sigue en un solo lugar (`documentosEnviados.ts`).
- El concesionario ve todo, como hoy. La exportación final no cambia.
- Tests por ruta, atendidos con `crm_app`, para cada causa y cada lugar. Si un assert de T1-495 exige lo contrario, cambia porque cambió la decisión, y la nota dice qué exigía y qué exige. `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; Ley 25.326, art. 4; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC). Dice que cambia lo decidido en T1-495.
- Decidida por la sesión de revisión en la PR #567, 2026-12-28, por delegación. «Interpretación: validar con el asesor».
