---
id: T1-40
titulo: Sucesos: pantallas del parte diario, el registro semestral y el plan de respuesta
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-33, T1-36]
requisitos: []
requiere_humano: false
---

## Objetivo

Pantallas de consulta del parte del día, del registro del semestre y del plan de respuesta con simulacros y capacitaciones, migradas de la demo sobre `@crm/ui`.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- El envío con constancia no está en esta tarea (T1-72): la pantalla muestra el contenido y el estado del reloj.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/ParteDiario.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/Registro.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/PlanRespuesta.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
