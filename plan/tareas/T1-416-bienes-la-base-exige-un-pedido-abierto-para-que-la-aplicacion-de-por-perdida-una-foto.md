---
id: T1-416
titulo: Bienes: la base exige un pedido abierto para que la aplicación dé por perdida una foto
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-398, T1-400]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

[T1-398](T1-398-bienes-prioridad-alta-cierre-manual-de-las-fotos-perdidas-con-registro.md) cierra a mano una foto perdida solo si una persona lo pide y otra lo confirma. La base impide confirmar un pedido propio, pero `crm_app` puede marcar `fallida` una foto sin ningún pedido. Un error en la aplicación podría cerrarla sin las dos personas, y no vuelve atrás.

## Criterio de aceptación

- Cuando quien escribe es `crm_app`, pasar una foto a `fallida` exige un pedido de cierre abierto que la incluya. Sin él, la base lo rechaza, con test.
- El worker (`crm_worker`, ADR 0018) sigue marcando las que encuentra perdidas al conciliar, sin pedido.
- En desarrollo, sin `DATABASE_URL_WORKER`, la conciliación sigue funcionando. Los tests que concilian como `crm_app` pasan a la credencial del worker y conservan sus asserts.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.3.5; REQ-BIE-005; ADR 0018; [plan/decisiones.md](../decisiones.md), 2026-12-24, «Fotos perdidas de las observaciones».

## Notas

- **Sensible:** es evidencia del estado de los bienes recibidos.
- Pedida por la sesión de revisión en la PR #435. Si exige cambiar cómo se separan las credenciales en desarrollo, es una decisión de arquitectura: ADR en `Propuesta` y tarea `bloqueada`.
