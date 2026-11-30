---
id: T1-108
titulo: Ambiente: comunicación fuera de plazo como «cumplido tarde» y edición con vencimiento recalculado sin error de permisos
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-79]
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimientos de la revisión de la PR #121 (T1-79).

## Criterio de aceptación

- Si el aviso del pasivo preexistente no conocido o la respuesta a un pedido de la AC sale fuera de plazo, el reloj muestra `cumplido_tarde`, no `cumplido`, como en sucesos y como ya modela `Cumplimiento` en `src/dominio/comunicaciones.ts`. Test de cada caso.
- Al editar un pedido o un pasivo después del envío, si el vencimiento recalculado cambia (por ejemplo, porque se cargó un feriado nuevo), la edición responde 409 con un motivo propio, no un 42501 de la base. Test de dominio o de aplicación con el calendario de feriados inyectado como dependencia (hoy los feriados están fijos en el código; si para inyectarlo hay que cambiar otro paquete, la tarea se bloquea y lo anota).

## Fuentes

- Revisión de la PR #121 (sesión de revisión, 2026-11-28).

## Notas

- Creada por T1-104 (2026-11-30). El segundo punto hoy no se puede dar porque los feriados están fijos en el código. Hay que resolverlo antes de que se puedan editar.
