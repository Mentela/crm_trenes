---
id: T0-13
titulo: Web: login OIDC con Keycloak y guardas por rol
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-10, T0-06]
requisitos: [REQ-PLA-006]
requiere_humano: false
---

## Objetivo

Login OIDC con PKCE contra el realm `crm`, refresco de token, cierre de sesión, cliente HTTP que adjunta el token y guardas de ruta por rol. Pantalla de acceso con `impeccable`.

## Criterio de aceptación

- E2E: login con el usuario de ejemplo del concesionario y logout
- REQ-PLA-006: el usuario CNRT no ve acciones de escritura
- Sesión vencida → vuelve al login sin perder la ruta

## Fuentes

- docs/adr/0004 y 0005

## Notas

- (sin notas)
