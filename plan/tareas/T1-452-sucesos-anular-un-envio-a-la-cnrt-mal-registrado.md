---
id: T1-452
titulo: Sucesos: anular un envío a la CNRT mal registrado
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-72]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

[T1-72](T1-72-sucesos-parte-y-registro-envio.md) guarda el envío del parte y del registro a la CNRT, y con eso la remisión queda cumplida y la alerta se apaga. Un envío cargado por error, o que rebotó, no se puede anular: el período figura como presentado sin estarlo.

## Criterio de aceptación

- Con permiso y alcance sobre todas las empresas de la línea, una persona anula un envío con motivo obligatorio (422 si falta). El envío no se borra: queda quién lo anuló, cuándo y por qué.
- Sin otro envío que valga, la remisión del período vuelve a pendiente o vencida y la alerta se enciende de nuevo, también si el plazo ya pasó.
- Anular dos veces el mismo envío responde 409. Anular mientras otra persona lo valida no deja las dos cosas.
- El historial y la exportación muestran el envío y su anulación. Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Técnico 8.4.1; contrato 24; anexo IV 5.5; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible:** plazos y presentaciones ante la autoridad. Prioridad media.
- Pedida por la sesión de revisión en la PR #454, 2026-12-24.
