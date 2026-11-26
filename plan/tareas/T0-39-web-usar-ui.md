---
id: T0-39
titulo: Web: usar @crm/ui y preparar el montaje de las pantallas de los módulos
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-38]
requisitos: []
requiere_humano: false
---

## Objetivo

Que `apps/web` use `@crm/ui` en lugar de sus copias y quede listo para montar las páginas que exportan los módulos ([ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)).

## Criterio de aceptación

- `apps/web` importa estilo, componentes, lógica de presentación, cliente HTTP, contexto de sesión de lectura, guarda de escritura y alcance desde `@crm/ui`, y se borran las copias locales (con sus tests, que ya viven en `@crm/ui`).
- El cliente OIDC (`sesion.ts`, `retorno.ts`) sigue en `apps/web` y alimenta el contexto de sesión de `@crm/ui`.
- `apps/web/src/modulos.ts` monta los `DescriptorDePagina` de una lista de módulos (vacía por ahora): registra la ruta, el tramo del breadcrumb, el ancho y la guarda de permiso. Test con un descriptor de prueba.
- Ningún cambio visual: los e2e existentes a 375 y 1280 px con axe siguen en verde sin tocarlos.
- `apps/web/DESIGN.md` dice dónde vive ahora el design system.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de la planificación de la etapa 1 (PR #32).
