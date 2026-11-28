---
id: T1-103
titulo: API: empresa concesionaria en el verificador de tokens y motivo en la auditoría de las rutas reservadas
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-86, T1-99]
requisitos: []
requiere_humano: true
---

## Objetivo

Completar en la API lo que T1-86 deja listo en identidad: sin la empresa concesionaria, el verificador rechaza todo token con un rol reservado.

## Criterio de aceptación

- `apps/api/src/arranque.ts` pasa `empresaConcesionaria` (de `CONCESION_EMPRESA`) a `crearVerificador`; test de arranque: un token de administración de la concesionaria entra y uno de otra empresa no.
- `apps/api/src/auditoria.ts` usa el `motivo` y el `momento` que expone T1-86 al auditar el uso de una ruta de administración o de datos reservados.

## Fuentes

- T1-86 (Notas)
- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md)

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
