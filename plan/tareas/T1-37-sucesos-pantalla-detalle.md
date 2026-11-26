---
id: T1-37
titulo: Sucesos: pantalla del detalle del suceso
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-25, T1-26, T1-27, T1-28, T1-29, T1-32]
requisitos: []
requiere_humano: false
---

## Objetivo

Detalle del suceso con sus relojes, avisos, normalización y convenio de pasajeros, migrado de la demo sobre `@crm/ui`.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- Los datos reservados no aparecen para ningún rol: la pantalla muestra solo cuántos hay (testigos, víctimas, descargos), con las rutas de conteos de T1-25 y T1-29, sin su contenido. Su lectura es T1-87.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/DetalleSuceso.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/componentes/Reloj.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): la pantalla no muestra datos reservados; su lectura queda en T1-87.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): depende de T1-25 y T1-29, que dan los conteos.
