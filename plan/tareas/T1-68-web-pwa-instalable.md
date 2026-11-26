---
id: T1-68
titulo: Web: PWA instalable con manifest y service worker
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-57]
requisitos: []
requiere_humano: false
---

## Objetivo

Hacer instalable la web (ADR 0005) con manifest, íconos y service worker de Vite, usando la cola de escritura sin conexión de `@crm/ui` (T1-57).

## Criterio de aceptación

- La app se instala y abre sin conexión en su cáscara; los pedidos a la API nunca se sirven desde la caché del service worker.
- Una versión nueva se activa sin dejar al usuario con una mezcla de versiones (aviso de actualización).
- e2e que simula sin conexión y vuelve.

## Fuentes

- [ADR 0005](../../docs/adr/0005-frontend-react-impeccable.md)
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
