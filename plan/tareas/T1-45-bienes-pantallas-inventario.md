---
id: T1-45
titulo: Bienes: pantallas del inventario, del relevamiento y de la capa geográfica de bienes
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-06, T1-43, T1-44]
requisitos: [REQ-BIE-008]
requiere_humano: false
---

## Objetivo

Pantallas del inventario a una fecha, del relevamiento de cada bien y de la capa geográfica que muestra cada tramo con su estado (con la situación del puerto `ConsultasDeRed`, agregada en T1-06).

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- La capa de bienes muestra cada tramo como en operación, sin operación, fuera de la concesión o en traspaso, con alternativa en tabla; la ruta que la alimenta es parte de esta tarea.
- La ruta que alimenta la capa filtra en SQL con `filtroDeAlcance`, con un test donde un usuario de otra empresa no ve bienes ajenos.
- Pasa REQ-BIE-008 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-42), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/BIE.md](../requisitos/BIE.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
