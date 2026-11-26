---
id: T1-57
titulo: UI: cola de escritura sin conexión para la PWA
etapa: 1
modulo: plataforma/ui
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Agregar a `@crm/ui` la cola de escritura sin conexión que prevé el ADR 0005 y el ADR 0010, para que las pantallas de campo guarden lo capturado y lo envíen al volver la conexión.

## Criterio de aceptación

- Guarda los pedidos en IndexedDB con una clave de idempotencia y los reintenta en orden al volver la conexión; un rechazo definitivo queda visible y no bloquea al resto.
- Nunca guarda el token en la cola: se pide al enviar (test que inspecciona lo guardado).
- Cada entrada guarda el `sub` y la empresa de quien la capturó. Solo se envía si el usuario de la sesión es el mismo. Si no, queda retenida y solo la ve ese usuario. Al cerrar la sesión a propósito, la app pide confirmación antes de borrar los pendientes de ese usuario. Test: con la cola llena se cambia de usuario y no se envía nada ajeno. La cola es opt-in: solo encola los pedidos cuyo descriptor declara `sinConexion: true`, y ningún formulario con datos reservados lo declara (test: un pedido sin la marca no se encola).
- Tests con `fake-indexeddb` y cobertura por archivo del repo (80/80/80/75).

## Fuentes

- [ADR 0005](../../docs/adr/0005-frontend-react-impeccable.md)
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): la cola queda atada al usuario que capturó (teléfono de campo compartido).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la cola no guarda datos reservados.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la cola es opt-in por descriptor.
