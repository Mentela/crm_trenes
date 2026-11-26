---
id: T1-26
titulo: Sucesos: pantalla del aviso nuevo con los once datos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-22]
requisitos: []
requiere_humano: false
---

## Objetivo

Primera pantalla del módulo, para que `apps/web` la monte enseguida (T1-65): el aviso inicial con los once datos, la ubicación por ramal y km y la clasificación, migrada de la demo sobre `@crm/ui` y las rutas de T1-22.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- Muestra los datos faltantes de los once y no deja marcar «informado» sin completarlos o justificar «no aplica»; los errores de la API se muestran junto al campo.
- Funciona con una mano en el teléfono: campos grandes, teclado numérico para el km y hora de conocimiento con la hora oficial.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/NuevoAviso.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/componentes/Comunes.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
