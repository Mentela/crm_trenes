---
id: T0-06
titulo: Identidad: OIDC, roles por empresa/línea/ramal y permisos
etapa: 0
modulo: plataforma/identidad
estado: lista
depende: [T0-01]
requisitos: [REQ-PLA-006]
requiere_humano: false
---

## Objetivo

Paquete `@crm/identidad`: verificación de JWT del realm `crm` (JWKS con `jose`), modelo `Usuario {id, empresa, roles, alcance: {lineas, ramales}}`, `puede(usuario, accion, recurso)` y plugin de Fastify que exige permiso declarado por ruta. Realm de desarrollo exportado en `infra/keycloak/realm-crm.json` con usuarios de ejemplo (concesionario, subcontratista de ramal, operador, CNRT). Emisor de tokens de prueba para tests.

## Criterio de aceptación

- REQ-PLA-006: un usuario de subcontratista de ramal no puede leer un recurso de otro ramal
- REQ-PLA-006: el rol CNRT puede leer y no puede escribir
- REQ-PLA-006: registrar una ruta sin permiso declarado lanza al arrancar
- Token vencido, firma inválida o emisor distinto → 401 problem+json

## Fuentes

- docs/adr/0004
- Contrato 7.2.10.2; técnico 10.2
- C:/Users/loren/Proyectos/demo_trenes/domain/tipos.ts (roles de la demo)

## Notas

- (sin notas)
