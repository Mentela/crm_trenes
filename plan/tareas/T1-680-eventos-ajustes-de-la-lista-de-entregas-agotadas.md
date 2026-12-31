---
id: T1-680
titulo: Eventos: ajustes de la lista de entregas agotadas
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-679]
requisitos: []
requiere_humano: true
---

## Objetivo

La lista de entregas agotadas de [T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md) la va a leer quien opera el sistema. Hay casos en que dice algo que no es, o en que una entrega no se puede cerrar nunca. Mientras esté pendiente, su evento tampoco se puede borrar, y puede llevar datos personales.

## Criterio de aceptación

- Un destino bloqueado por seguridad (dirección privada, o sin https) tiene su propio código, sin la dirección. Hoy figura como «el receptor no contestó» (test).
- Los intentos de una externa no bajan después de un reenvío (test).
- La base y `CODIGO` de `fallas.ts` aceptan solo códigos con la forma de los que se producen. Hoy pasa un texto con un nombre y un DNI si no tiene acentos ni signos (test con ese caso). El `SPEC.md` dice lo que de verdad controla.
- Vaciar la tabla (`TRUNCATE`) con pendientes falla, también para la dueña (test).
- **Una pendiente cuyo destinatario ya no existe se puede cerrar a mano,** con un motivo de una lista y con auditoría. Es un caso de uso: la ruta es de [T1-662](T1-662-api-ver-y-reenviar-las-entregas-agotadas.md).
- Las externas de eventos con `externo = false`, anteriores a la migración 0007, se cierran como `no_realizada` (test).
- La migración no borra ni reescribe eventos.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004; Ley 25.326, arts. 9 y 16
- `plataforma/eventos/src/revisionDeAgotadas.ts`, `agotadas.ts` y `fallas.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #663, 2026-12-31. No la frenó.
