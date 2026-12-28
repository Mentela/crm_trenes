---
id: T1-547
titulo: Eventos: una suscripción no admite usuario ni clave en la dirección
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-541]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

`crearSuscripcion` acepta una dirección con usuario y clave adentro (`https://usuario:clave@servidor/…`) y la guarda en claro. Un aviso ya va firmado con el secreto de la suscripción (HMAC, ADR 0003), así que esa clave no hace falta para saber quién lo manda.

## Criterio de aceptación

- Una dirección con usuario, con clave o con las dos se rechaza con `suscripcion-invalida` y un mensaje que dice qué sacar. Ni la respuesta ni el log repiten la dirección.
- Con las demás direcciones no cambia nada, tampoco con `permitirHttp`.
- Las suscripciones que ya están guardadas siguen despachando: no hay migración.
- Test de los tres casos y de que no se guarda nada. `pnpm verificar` en verde.

## Fuentes

- Técnico 9.2.1 inc. 4 y 9.2.3; Ley 25.326, art. 9; REQ-PLA-004.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Sin apuro: hoy ninguna ruta da de alta suscripciones.
- Si un sistema externo exige usuario y clave, se guardan aparte, como el secreto: eso sería otra tarea.
- Pedida por la sesión de revisión en la PR #560, 2026-12-28.
