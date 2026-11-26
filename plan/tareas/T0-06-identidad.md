---
id: T0-06
titulo: Identidad: OIDC, roles por empresa/línea/ramal y permisos
etapa: 0
modulo: plataforma/identidad
estado: lista
depende: [T0-01]
requisitos: [REQ-PLA-006]
requiere_humano: true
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

Plan (variante autónoma, la spec es este archivo):

1. Paquete `plataforma/identidad` (`@crm/identidad`) con `jose`, `fastify` y `@crm/nucleo`.
2. `src/permisos.ts`: modelo `Usuario {id, nombre, empresa, roles, alcance: {empresas, lineas, ramales}}`, catálogo de roles (concesionario, subcontratista, operador, cnrt), `puede(usuario, accion, recurso)` y `exigir()` (fuera de alcance → 404, acción no permitida sobre algo visible → 403, como pide `nucleo/errores.ts`). Tests REQ-PLA-006 de ramal ajeno y CNRT solo lectura.
3. `src/verificador.ts`: verificación de JWT del realm `crm` con `jose` (JWKS remoto en producción, local en tests), reloj inyectable y mapeo de claims de Keycloak a `Usuario`. `src/pruebas.ts`: emisor de tokens de prueba (export `@crm/identidad/pruebas`).
4. `src/plugin.ts`: plugin de Fastify que exige `config.permiso` en cada ruta (lanza al registrar), autentica (401 problem+json con `WWW-Authenticate`), autoriza la acción por rol (403) y audita cada consulta de un rol con consulta auditada (CNRT) con `auditarConsulta`, que inyecta la app.
5. Realm de desarrollo con los cuatro usuarios de ejemplo y un test que lo contrasta con el catálogo de roles y con los claims que lee el verificador.
