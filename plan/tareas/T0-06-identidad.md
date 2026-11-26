---
id: T0-06
titulo: Identidad: OIDC, roles por empresa/línea/ramal y permisos
etapa: 0
modulo: plataforma/identidad
estado: hecha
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

Hecho (2026-11-26):

- `@crm/identidad` exporta `puede`, `exigir`, `filtroDeAlcance`, `consultaAuditada`, `crearVerificador`, `usuarioDesdeClaims`, el plugin `identidad` y `usuarioDe`; `@crm/identidad/pruebas` exporta `crearEmisorDePrueba`, `claimsDe` y `USUARIOS_DE_EJEMPLO`. 51 tests (permisos, verificador, plugin con `fastify.inject`, realm).
- Modelo: `Usuario {id, nombre, empresa, roles, alcance: {empresas, lineas, ramales}}`. Sumé `empresas` al alcance porque el subcontratista de ramal trabaja sobre datos del concesionario en su ramal (su empresa no alcanza). Mínimo privilegio: sin atributo `empresas` ve solo la suya; sin `lineas` o `ramales` no ve ninguna; `*` es sin restricción. Con una dimensión restringida, un recurso que no la trae (p. ej. de toda la línea para quien tiene ramales puntuales) queda fuera.
- Fuera de alcance → 404 (no confirma que el recurso existe, contrato 7.2.10.2); acción no permitida sobre algo visible → 403. El rol `cnrt` es de solo lectura y domina aunque el usuario tenga otro rol que escriba.
- Plugin: lanza al registrar una ruta sin `config.permiso` válido (también en plugins hijos) y una ruta registrada antes que el plugin responde 500 en vez de quedar abierta. 401 problem+json con `WWW-Authenticate` para token ausente, vencido (`token-vencido`, para que la web refresque), firma inválida, emisor o audiencia distintos, o `typ` distinto de `Bearer`. Si el JWKS no responde sale 500 (no se disfraza de 401). Cada consulta (`accion: "leer"`) de un rol con consulta auditada (CNRT) llama a `auditarConsulta`, que es obligatoria; si falla, la consulta no se responde.
- Verificado también a mano contra un Keycloak 26.4 real (contenedor descartable en :18080 con este realm): los tokens de los cuatro usuarios de ejemplo dan exactamente `USUARIOS_DE_EJEMPLO`.
- Revisión: no había herramienta para lanzar revisores en contexto limpio en esta corrida; hice la revisión de seguridad yo y corregí dos cosas (audiencia obligatoria y rechazo de ID tokens; caída del JWKS como 500).

Pendiente fuera del alcance de esta tarea (tocar esto no entra en `plataforma/identidad`):

- **infra/keycloak/realm-crm.json**: `infra/` es de control. El realm quedó en `plataforma/identidad/keycloak/realm-crm.json`; una persona tiene que copiarlo (o apuntar el volumen de `docker-compose.yml`) a `./infra/keycloak` para que `pnpm infra --profile identidad` lo importe. Usuarios `concesionario`, `subcontratista`, `operador` y `cnrt`, contraseña de desarrollo `crm-desarrollo`. Los atributos de alcance solo los edita un administrador (user profile).
- **apps/api (T0-11)**: registrar `identidad` en `crearApp` antes de las rutas, declarar `config: { permiso: "publico" }` en `/salud`, conectar `auditarConsulta` con la auditoría (T0-03) y configurar `emisor`/`audiencia` (`crm-api`) por variables de entorno.
- **apps/web (T0-13)**: el cliente `crm-web` es público con PKCE S256 y redirige a `http://localhost:5173/*`; ajustar si Vite usa otro puerto.
- Claves de API para sistemas externos (ADR 0004) y MFA obligatoria en el realm quedan para cuando lleguen esas integraciones.
