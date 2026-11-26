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
- 2026-11-26, agente autónomo. Plan: (1) `apps/web` depende de `@crm/ui` (`workspace:*`); se borran `componentes/`, `avisos/`, `alcance/`, `estilo/tokens.css` y `base.css`, `logica/hora|plazo|texto` y `sesion/contexto.tsx` con sus tests, y los imports pasan a `@crm/ui`; `main.tsx` conecta la sesión con `@crm/ui/sesion` y carga el design system importando `@crm/ui` antes que el shell. (2) Quedan en la web solo las partes que conocen Keycloak o el router: `usuarioDesdeToken` y `alcanceDesdeToken` (con sus tests, que estaban en `alcance.test.ts` y pasan a `usuario.test.ts`), `exigirSesion` y `accesoPorVencimiento`, y `obtenerSalud` sobre `pedir`. (3) TDD de `src/modulos.ts`: test de componente con un router en memoria y un descriptor de prueba (ruta registrada bajo `/modulos/<slug>`, parámetros al componente, tramo de migas, ancho y guarda de escritura con «solo lectura»), después el montaje y su conexión en `rutas.tsx`. (4) La shell toma el módulo en pantalla del camino (`/modulos/<slug>`) y no del parámetro `$slug`, porque un módulo montado tiene ruta estática; las migas no repiten un tramo cuando el índice del módulo comparte camino con el módulo. (5) `DESIGN.md` y `docs/arquitectura.md` al día; e2e existentes sin tocar.
