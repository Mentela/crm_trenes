---
id: T1-494
titulo: Sucesos: prioridad alta: reservar a mano una causa o una medida al emitir
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-465]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Antes de mandar un registro a la CNRT, el sistema tapa en las causas y las medidas a las personas cargadas en el suceso ([T1-465](T1-465-sucesos-afinar-el-filtro-de-personas-en-los-textos-que-se-mandan-a-la-cnrt.md)). A quien no está cargado no lo reconoce, y hoy lo único que se puede hacer es cargarlo, aunque no haya participado. **Tiene que estar antes del primer registro o envío real.**

## Criterio de aceptación

- Al emitir, quien presenta puede marcar una causa o una medida para que salga entera como «[reservado]». El motivo es obligatorio.
- Se guarda quién la reservó y cuándo. El texto original no cambia, y se sigue leyendo con el permiso de datos reservados.
- La CNRT ve que ese texto se reservó a mano, sin el motivo ni quién fue.
- El motivo no va en claro en la auditoría ni en los eventos: va en una tabla reservada, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md).
- La pantalla dice qué hacer cuando un texto nombra a alguien. Si la pantalla no entra en esta PR, se propone otra tarea.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta:** decide qué datos personales salen hacia la autoridad.
- Pedida por la sesión de revisión en la PR #505, 2026-12-25.
