---
id: T1-451
titulo: Sucesos: emitir, enviar y validar el parte y el registro desde la pantalla
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-72]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

[T1-72](T1-72-sucesos-parte-y-registro-envio.md) emite el parte diario y el registro semestral y guarda la constancia de su envío a la CNRT, pero solo por la API. Las pantallas todavía no lo hacen.

## Criterio de aceptación

- Desde la pantalla del parte y la del registro, el concesionario emite el documento con su fecha de corte, lo baja y registra el envío con hora, canal, destinatario, constancia y acuse.
- Antes de registrar el envío, la pantalla muestra qué causas y medidas salieron «[reservado]» y pide confirmar que se leyeron todas: el filtro no reconoce todos los casos (Ley 25.326).
- Se ve el estado de la remisión del período: pendiente, vencida, cumplida o a validar. Quien puede validar un envío fuera de término lo aprueba o rechaza ahí; quien lo registró, no.
- Las acciones se muestran solo a quien las puede hacer, y los errores de la API se leen en la pantalla sin perder lo cargado.
- Estados de carga, vacío y error, accesibilidad y e2e. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Técnico 8.4; contrato 24; anexo IV 5.5; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible:** presentaciones ante la autoridad y datos personales. Prioridad media.
- Propuesta en [T1-72](T1-72-sucesos-parte-y-registro-envio.md) (PR #454), 2026-12-24.
