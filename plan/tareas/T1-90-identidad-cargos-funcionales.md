---
id: T1-90
titulo: Identidad: cargos funcionales en el token, separados de los roles de base, con su alcance de línea o ramal
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Primera parte del [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md) (opción A, aceptada): que el usuario traiga en el token los cargos que ocupa (Jefe de Vía y Obras, de Transporte, de Mecánica, de UP, Referente de Seguridad Operacional, responsable del concesionario, responsable del operador), para que cada cargo lo firme quien lo ocupa.

## Criterio de aceptación

- `Usuario` suma `cargos`: lista de `{ cargo, linea?, ramal? }`, separada de `roles`. Un cargo no da acciones ni alcance: `exigir`, `puede` y `filtroDeAlcance` no cambian (test).
- El verificador lee los cargos de un claim propio del token; un cargo desconocido o mal formado se descarta y no rompe el login (test).
- El catálogo de cargos vive en `@crm/identidad` con su artículo (SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5; SO-001 IV.4.5).
- Una función pura `ocupaCargo(usuario, cargo, { linea, ramal })` dice si el usuario ocupa ese cargo para esa ubicación (un Jefe de Vía y Obras de una línea no ocupa el cargo en otra) (test).
- El realm de desarrollo y el emisor de tokens de prueba (`@crm/identidad/pruebas`) permiten dar cargos a un usuario; los tests existentes siguen en verde sin cambiar sus asserts.
- `docs/arquitectura.md` suma el patrón: cargo funcional en el token, distinto del rol de base.

## Fuentes

- [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md)
- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md)
- `plataforma/identidad/src/permisos.ts` (los roles funcionales se suman cuando un módulo los necesita)

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #86 (comentarios de revisión en la PR).
- `requiere_humano: true`: toda tarea de `plataforma/identidad` la aprueba una persona.
