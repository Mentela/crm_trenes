---
id: T1-103
titulo: API: empresa concesionaria en el verificador de tokens y motivo en la auditoría de las rutas reservadas
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-86, T1-99, T1-112]
requisitos: []
requiere_humano: true
---

## Objetivo

Completar en la API lo que T1-86 deja listo en identidad: sin la empresa concesionaria, el verificador rechaza todo token con un rol reservado.

## Criterio de aceptación

- `apps/api/src/arranque.ts` pasa `empresaConcesionaria` (de `CONCESION_EMPRESA`) a `crearVerificador`; test de arranque: un token de administración de la concesionaria entra y uno de otra empresa no.
- `apps/api/src/auditoria.ts` usa el `motivo` y el `momento` que expone T1-86 al auditar el uso de una ruta de administración o de datos reservados, y registra una escritura como escritura (no como `consulta`).
- Con el verificador de T1-112, un token válido con un rol reservado que no corresponde (otra empresa, sin `empresaConcesionaria` configurada o combinado con un rol que no lo admite) recibe en una ruta de la API **403** `rol-reservado-no-habilitado`, no 401: no es una sesión vencida. Test de la ruta. El 403 lo lanza `plataforma/identidad` (T1-112); esta tarea no toca identidad. La web lo muestra en T1-109.

## Fuentes

- T1-86 (Notas)
- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md)

## Notas

- Ajustada en la revisión de la PR #126: el 401 sale de `plataforma/identidad/src/verificador.ts`, no de `apps/api`, y desde la API no se distingue sin parsear `detalle`. El cambio del código de error pasa a T1-112 (identidad, humana), de la que esta depende.
- Ampliada por T1-104 (2026-11-30) con los seguimientos de la revisión de la PR #116 (sesión de revisión): el 401 hacía que la web mostrara «Tu sesión venció» en bucle. Mientras no esté hecha, no asignar roles reservados en Keycloak.
- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
