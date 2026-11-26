# 0004. Identidad con OIDC y Keycloak

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

Usuarios de varias empresas (concesionario, subcontratistas por ramal, operadores, CNRT), con roles por empresa, línea y ramal, MFA, y separación de información frente al operador vinculado (contrato 7.2.10.2). La demo no tiene login.

## Opciones consideradas

| Opción                                    | A favor                                                                                      | En contra                               | Costo de operar |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------- | --------------- |
| A. Keycloak (OIDC) autoalojado            | Federación con el directorio del cliente, MFA, sin costo por usuario, datos en el mismo país | Hay que operarlo                        | Medio           |
| B. Proveedor gestionado (Auth0, Entra ID) | Sin operar                                                                                   | Costo por usuario; datos fuera del país | Bajo            |
| C. Login propio                           | —                                                                                            | Más riesgo, sin federación              | —               |

## Decisión

Opción A. La API valida el token (JWT) del realm `crm`; los permisos se resuelven en `plataforma/identidad` como `puede(usuario, accion, recurso)` con el alcance empresa/línea/ramal. Los usuarios de la CNRT tienen rol de solo lectura y cada consulta suya queda auditada. Las claves de API para sistemas externos se mantienen (patrón de la demo).

## Consecuencias

- En desarrollo y en tests, Keycloak corre en `docker compose`; los tests unitarios usan un emisor de tokens de prueba.
- Toda ruta declara su permiso; una ruta sin permiso declarado falla en el test de contrato.
